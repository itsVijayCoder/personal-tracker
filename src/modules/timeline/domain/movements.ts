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
import type { Item, ItemState } from "./item"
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
      /** What a date takes. One that was missed never takes more than was missing since its day. */
      const takes = (
        { due, on, waits }: Pick<PlannedMove, "due" | "on" | "waits">,
        change: Paise,
      ): Paise => {
        if (due >= today) return take(on, change)
        const seen = due < check.date ? check.date : due
        // It leaves today, so it takes what is owed today, with the interest that was added since.
        if (waits) return change > 0 && wasCleared(seen) ? 0 : take(on, change)
        // The last look had all of the days before it, so one of those changes nothing for the next.
        if (due < check.date) return Math.min(change, Math.max(0, -balance))
        const payment = { on: due, change }
        const taken = change > 0 ? mostTaken(terms, check, { moves, payment }) : change
        moves.push({ on: due, change: taken })
        // It has saved interest since its own day, or cost some.
        take = followLoan(terms, loanHolds(terms, check, { moves, today }), addedUpTo)
        return taken
      }
      const owed = () => 0 - take.holds(today)
      return [[account.id, { takes, owed, since: check.date }] as const]
    }),
  )

/** Whether nothing was owed on a loan for a date that is over, whatever else waits to be paid to it. */
export const owedNothing = (
  { accounts, today }: Pick<MoneySnapshot, "accounts" | "today">,
  { loanId, due, amount }: { loanId: string; due: DateKey; amount: Paise },
): boolean =>
  followLoans(accounts, today).get(loanId)?.takes({ due, on: today, waits: false }, amount) === 0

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
  // What another amount starts anew has an id of its own, and stays in its place.
  const orderOf = ({ item }: ItemState) => `${rank(item)} ${item.seriesId} ${item.id}`
  const inOrder = items.toSorted((a, b) => (orderOf(a) < orderOf(b) ? -1 : 1))
  const dates = inOrder.flatMap((state) => {
    const isAsked = mustBeConfirmed(state.item, sides)
    const isNeverCounted = isFromPerson(state.item, sides)
    return openOccurrences(state, today, until).map(({ due, on, reopened: waits }) => {
      const awaited = isNeverCounted || (isAsked && due <= today)
      return { item: state.item, due, on, awaited, waits }
    })
  })
  // What time has settled since happened on its own day, before anything of today. What waits did not.
  const happens = ({ on, due, waits }: (typeof dates)[number]) => (waits ? on : due)
  dates.sort((a, b) => inTime(a.on, b.on) || inTime(happens(a), happens(b)))
  // But a loan may have given it on its day. What time has settled does not know that, and only what
  // had found nothing to pay pays it back then. The days ahead count on that.
  const given = dates.filter(({ item, due, waits }) => {
    const since = loans.get(item.accountId)?.since ?? today
    return waits && since <= due && due < today && today < until
  })
  const first = given.length > 0 ? dates.filter(({ due, waits }) => due < today && !waits) : []
  const made = new Set<(typeof dates)[number]>()
  const moves = [...first, ...given, ...dates].flatMap((date): PlannedMove[] => {
    if (made.has(date)) return []
    const { entryKind: kind, accountId, toAccountId } = date.item
    let { amount } = date.item
    if (!date.awaited) {
      amount = loans.get(toAccountId ?? "")?.takes(date, amount) ?? amount
      const from = { ...date, waits: date.waits && !given.includes(date) }
      loans.get(accountId)?.takes(from, kind === "in" ? amount : -amount)
    }
    if (amount === 0) return []
    made.add(date)
    return [{ of: "item", ...date, amount, effects: effect({ ...date.item, kind, amount }) }]
  })
  return { moves, loans }
}

/** What the items will move up to a day, in order, with everything that is overdue. */
export const plannedUntil = (snapshot: Facts, until: DateKey): readonly PlannedMove[] =>
  follow(snapshot, until).moves

/** What is owed on each loan once everything that is due by today has happened. */
export const owedAfterToday = (snapshot: Facts): ReadonlyMap<string, Paise> =>
  new Map([...follow(snapshot, snapshot.today).loans].map(([id, { owed }]) => [id, owed()]))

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
