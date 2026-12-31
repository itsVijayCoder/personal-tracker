import type { DateKey } from "@/shared/date"
import { invariant } from "@/shared/invariant"
import type { Paise } from "@/shared/money"
import {
  type BillAhead,
  billsAhead,
  type CardAccount,
  changeOf,
  countsAfter,
  type Effect,
  effect,
  followLoan,
  interestAddedUpTo,
  isCounted,
  loanHolds,
  type LoanMove,
  mostTaken,
} from "@/modules/money/domain"
import type { Item } from "./item"
import { entryFor } from "./item-entry"
import { isFromPerson, mustBeConfirmed, openOccurrences, type Sides } from "./open"
import type { AccountState, MoneySnapshot } from "./snapshot"

/** Money that will move on a day to come. */
interface Moves {
  on: DateKey
  amount: Paise
  /** What it does to each account. */
  effects: readonly Effect[]
}
export interface PlannedMove extends Moves {
  of: "item"
  item: Item
  due: DateKey
  /** Money to come that no figure counts on: due by today and not confirmed, or from a person. */
  awaited: boolean
  /** Somebody said that it has not happened yet, so time does not settle it. */
  waits: boolean
}
export interface CardBillMove extends Moves {
  of: "card-bill"
  card: CardAccount
  bill: BillAhead
}
export type Movement = PlannedMove | CardBillMove

/** Tells the accounts that are part of safe to spend from the others. */
export function countedIn({ accounts }: Pick<MoneySnapshot, "accounts">) {
  const counted = new Set(
    accounts.flatMap(({ account }) => (isCounted(account) ? [account.id] : [])),
  )
  return (accountId: string) => counted.has(accountId)
}

/** The same, and which of them are people. */
export function sidesIn(snapshot: Pick<MoneySnapshot, "accounts">): Sides {
  const people = new Set(
    snapshot.accounts.flatMap(({ account }) => (account.holder === "person" ? [account.id] : [])),
  )
  return { counts: countedIn(snapshot), isPerson: (accountId) => people.has(accountId) }
}

/** The accounts that behave as cards. */
export const cardsIn = ({ accounts }: Pick<MoneySnapshot, "accounts">) =>
  accounts.flatMap(({ account, balance }) =>
    account.holder === "me" && account.card !== null
      ? [{ account: { ...account, card: account.card }, balance }]
      : [],
  )

/** Follows each loan through what is planned for it, and through the dates that have passed. */
const followLoans = (accounts: readonly AccountState[], today: DateKey) =>
  new Map(
    accounts.flatMap(({ account, balance, check, entries }) => {
      const terms = account.holder === "me" ? account.loan : null
      if (terms === null) return []
      const addedUpTo = interestAddedUpTo(terms, check.date, today)
      let take = followLoan(terms, balance, addedUpTo)
      const moves: LoanMove[] = entries
        .filter((entry) => entry.date <= today && countsAfter(check, entry))
        .map((entry) => ({ on: entry.date, change: changeOf(entry, account.id) }))
      /** Whether nothing was owed on it at the end of a day, or of one since. */
      const wasCleared = (since: DateKey): boolean => {
        // Interest only adds to it, so only what moves can clear it.
        const days = [since, ...moves.map(({ on }) => on).filter((on) => on > since)]
        return days.some((day) => {
          const until = { moves: moves.filter(({ on }) => on <= day), today: day }
          return loanHolds(terms, check, until) >= 0
        })
      }
      const holdsWith = (more: readonly LoanMove[]) =>
        loanHolds(terms, check, { moves: [...moves, ...more], today })
      const given: LoanMove[] = []
      /** What a date takes. One that was missed never takes more than was missing since its day. */
      const takes = (
        { due, on, waits }: Pick<PlannedMove, "due" | "on" | "waits">,
        change: Paise,
      ): Paise => {
        if (due >= today) return take(on, change)
        const seen = due < check.date ? check.date : due
        // It leaves today, so it takes what is owed today, with the interest that was added since.
        if (waits && change > 0) return wasCleared(seen) ? 0 : take(on, change)
        // What a loan gives has cost interest since its own day, if somebody says that it was that.
        if (waits) {
          const before = holdsWith(given)
          given.push({ on: due, change })
          take(on, holdsWith(given) - before)
          return change
        }
        // The last look had all of the days before it, so one of those changes nothing for the next.
        if (due < check.date) return Math.min(change, Math.max(0, -balance))
        const payment = { on: due, change }
        const taken = change > 0 ? mostTaken(terms, check, { moves, payment }) : change
        moves.push({ on: due, change: taken })
        // It has saved interest since its own day, or cost some.
        take = followLoan(terms, loanHolds(terms, check, { moves, today }), addedUpTo)
        return taken
      }
      return [[account.id, { takes, owedOn: (day: DateKey) => 0 - take.holds(day) }] as const]
    }),
  )

/** Whether nothing was owed on a loan for a date that is over, whatever else waits to be paid to it. */
export const owedNothing = (
  { accounts, today }: Pick<MoneySnapshot, "accounts" | "today">,
  { loanId, ...date }: { loanId: string } & Pick<PlannedMove, "due" | "amount" | "waits">,
): boolean =>
  followLoans(accounts, today)
    .get(loanId)
    ?.takes({ ...date, on: today }, date.amount) === 0

const inTime = (a: DateKey, b: DateKey) => (a < b ? -1 : a > b ? 1 : 0)

type Facts = Pick<MoneySnapshot, "accounts" | "items" | "today">

/** What the items will move up to a day, in order, and the loans as they are by then. */
function follow(snapshot: Facts, until: DateKey) {
  const { today, accounts, items } = snapshot
  const sides = sidesIn(snapshot)
  const { counts } = sides
  const loans = followLoans(accounts, today)
  const cards = new Set(cardsIn(snapshot).map(({ account }) => account.id))
  // On one day a loan grows first, then the accounts that count pay it, and cards, which they pay
  // back. So a last payment is shared out in one way only, the one that shows less as safe.
  const rank = ({ accountId }: Item) =>
    loans.has(accountId) ? 0 : counts(accountId) ? 1 : cards.has(accountId) ? 2 : 3
  // Of the loans one gives before another one pays it, or that would find less to pay.
  const passesOn = (id: string | null, through: readonly string[] = []): number =>
    id === null || !loans.has(id) || through.includes(id)
      ? 0
      : items
          .filter(({ item }) => item.accountId === id)
          .map(({ item }) => 1 + passesOn(item.toAccountId, [...through, id]))
          .reduce((most, one) => Math.max(most, one), 0)
  const depth = ({ accountId, toAccountId }: Item) =>
    loans.has(accountId) ? passesOn(toAccountId) : 0
  // What another amount starts anew has an id of its own, and stays in its place.
  const inOrder = items
    .map((state) => ({
      state,
      order: `${rank(state.item)} ${String(depth(state.item)).padStart(3, "0")} ${state.item.seriesId} ${state.item.id}`,
    }))
    .sort((a, b) => (a.order < b.order ? -1 : 1))
  const dates = inOrder.flatMap(({ state }) => {
    const isAsked = mustBeConfirmed(state.item, sides)
    const isNeverCounted = isFromPerson(state.item, sides)
    return openOccurrences(state, today, until).map(({ due, on, reopened: waits }) => {
      const awaited = isNeverCounted || (isAsked && due <= today)
      return { item: state.item, due, on, awaited, waits }
    })
  })
  // What time has settled since happened on its own day, before anything of today. What waits did not.
  const happens = ({ on, due, waits, awaited }: (typeof dates)[number]) =>
    waits || awaited ? on : due
  const moves = dates
    .sort((a, b) => inTime(a.on, b.on) || inTime(happens(a), happens(b)))
    .flatMap((date): PlannedMove[] => {
      const { entryKind: kind, accountId, toAccountId } = date.item
      let { amount } = date.item
      if (!date.awaited) {
        const paid = toAccountId === null ? undefined : loans.get(toAccountId)
        amount = paid?.takes(date, amount) ?? amount
        loans.get(accountId)?.takes(date, kind === "in" ? amount : -amount)
      } else if (kind === "move") {
        // What waits to arrive from a loan is owed on it already. Only the arriving is left out.
        loans.get(accountId)?.takes({ ...date, waits: true }, -amount)
      }
      if (amount === 0) return []
      return [
        { of: "item", ...date, amount, effects: effect({ kind, accountId, toAccountId, amount }) },
      ]
    })
  return { moves, loans }
}

/** What the items will move up to a day, in order, with everything that is overdue. */
export const plannedUntil = (snapshot: Facts, until: DateKey): readonly PlannedMove[] =>
  follow(snapshot, until).moves

/** What is owed on each loan once everything that is due by today has happened. */
export function owedAfterToday(snapshot: Facts): ReadonlyMap<string, Paise> {
  const { today } = snapshot
  const loans = [...follow(snapshot, today).loans]
  return new Map(loans.map(([id, { owedOn }]) => [id, owedOn(today)]))
}

/**
 * What a date that is over still takes: of a loan no more than is owed on it. Null when that is
 * nothing, or when the date is settled.
 */
export const amountDue = (
  snapshot: MoneySnapshot,
  { itemId, due }: { itemId: string; due: DateKey },
): Paise | null =>
  plannedUntil(snapshot, snapshot.today).find((move) => move.item.id === itemId && move.due === due)
    ?.amount ?? null

/** What leaves for the bills of one card up to a day, with what is planned on it and paid to it. */
export function billsOf(
  account: CardAccount,
  snapshot: MoneySnapshot,
  planned: readonly PlannedMove[],
  { until, relyOnOthers }: { until: DateKey; relyOnOthers: boolean },
): readonly BillAhead[] {
  const { cards, today } = snapshot
  const facts = cards.find(({ accountId }) => accountId === account.id)
  invariant(facts !== undefined, "a card without its facts")
  const counts = countedIn(snapshot)
  const entries = planned
    .filter(({ awaited, item }) => {
      const isCharge = item.accountId === account.id && item.entryKind !== "in"
      return !awaited && (isCharge || item.toAccountId === account.id)
    })
    .map(({ item, due, on: date, amount, waits }) => ({
      entry: entryFor(item, { id: `${item.id} ${due}`, amount, date, now: afterAll }),
      waits,
    }))
  return billsAhead(account, facts, entries, { today, until, counts, relyOnOthers })
}
/** What is planned comes after everything that was said of its day. */
const afterAll = Number.MAX_SAFE_INTEGER

/** Everything that will move up to a day, card bills on their due days, in order. */
export function movementsUntil(snapshot: MoneySnapshot, until: DateKey): readonly Movement[] {
  const planned = plannedUntil(snapshot, until)
  const cardBills = cardsIn(snapshot).flatMap(({ account: card }) => {
    const bills = billsOf(card, snapshot, planned, { until, relyOnOthers: true })
    return bills.map((bill): CardBillMove => {
      const sides = { accountId: bill.paidFromId, toAccountId: card.id }
      const { on, amount } = bill
      return {
        of: "card-bill",
        on,
        amount,
        effects: effect({ kind: "move", ...sides, amount }),
        card,
        bill,
      }
    })
  })
  return [...planned, ...cardBills]
}
