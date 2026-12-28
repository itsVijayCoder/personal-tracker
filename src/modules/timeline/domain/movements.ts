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
  leastOwed,
  type LoanMove,
} from "@/modules/money/domain"
import type { Item } from "./item"
import { mustBeConfirmed, openOccurrences } from "./open"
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
  /** Money that was due by today and that nobody has confirmed. No figure counts on it. */
  awaited: boolean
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
      const take = followLoan(terms, balance, interestAddedUpTo(terms, check.date, today))
      const moves: LoanMove[] = entries
        .filter((entry) => entry.date <= today && countsAfter(check, entry))
        .map((entry) => ({ on: entry.date, change: changeOf(entry, account.id) }))
      /** What a date takes. One that was missed never takes more than was missing since its day. */
      const takes = ({ due, on }: Pick<PlannedMove, "due" | "on">, change: Paise): Paise => {
        const isLate = due < today && due >= check.date
        const most = isLate && change > 0 ? leastOwed(terms, check, moves, due) : change
        const taken = take(on, Math.min(change, most))
        if (isLate) moves.push({ on: due, change: taken })
        return taken
      }
      return [[account.id, takes] as const]
    }),
  )

/** What the items will move up to a day, in order, with everything that is overdue. */
export function plannedUntil(snapshot: MoneySnapshot, until: DateKey): readonly PlannedMove[] {
  const { today, accounts, items } = snapshot
  const counts = countedIn(snapshot)
  const loans = followLoans(accounts, today)
  // On one day a loan grows first, then the accounts that count pay it, so that a last payment is
  // shared out in one way only, the one that shows less as safe.
  const rank = ({ accountId }: Item) => (loans.has(accountId) ? 0 : counts(accountId) ? 1 : 2)
  const inOrder = items
    .map((state) => ({ state, order: `${rank(state.item)} ${state.item.id}` }))
    .sort((a, b) => (a.order < b.order ? -1 : 1))
  const dates = inOrder.flatMap(({ state }) => {
    const confirmed = mustBeConfirmed(state.item, counts)
    return openOccurrences(state, today, until).map(({ due, on }) => {
      return { item: state.item, due, on, awaited: confirmed && due <= today }
    })
  })
  return dates
    .sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0))
    .flatMap((date) => {
      const { entryKind: kind, accountId, toAccountId } = date.item
      let { amount } = date.item
      if (!date.awaited) {
        const paid = toAccountId === null ? undefined : loans.get(toAccountId)
        amount = paid?.(date, amount) ?? amount
        loans.get(accountId)?.(date, -amount)
      }
      if (amount === 0) return []
      return [
        { of: "item", ...date, amount, effects: effect({ kind, accountId, toAccountId, amount }) },
      ]
    })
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

/** The bills of one card up to a day, with the charges that are planned for it. */
export function billsOf(
  { account, balance }: ReturnType<typeof cardsIn>[number],
  { cards, today }: MoneySnapshot,
  planned: readonly PlannedMove[],
  until: DateKey,
): readonly BillAhead[] {
  const charges = planned.flatMap(({ on, item, amount, awaited }) =>
    item.accountId === account.id && item.entryKind !== "in" && !awaited ? [{ on, amount }] : [],
  )
  return billsAhead(account, balance, factsOf(account, cards), charges, today, until)
}

function factsOf({ id }: CardAccount, cards: MoneySnapshot["cards"]) {
  const facts = cards.find(({ accountId }) => accountId === id)
  invariant(facts !== undefined, "a card without its facts")
  return facts
}

/**
 * The bills that a payment planned for a day finds open, oldest first, and the one that is out then.
 * Each is followed as time will treat it: it is settled on its due day, unless it waits for a person.
 * What is left of one that waits is on the next bill, and is settled or waits with that one.
 */
function openOn<Bill extends BillAhead>(bills: readonly Bill[], day: DateKey) {
  let carried: readonly Bill[] = []
  for (const [index, bill] of bills.entries()) {
    if (day <= bill.endsOn) {
      const isSettled = day > bill.dueDate && !bill.waits
      if (isSettled) return { open: bills.slice(index + 1) }
      const open = [...carried, ...bills.slice(index)]
      return day > bill.statementDate ? { open, out: bill } : { open }
    }
    carried = bill.waits ? [...carried, bill] : []
  }
  return { open: carried }
}

/** Pays what a planned payment finds open and may pay, one bill after the other. */
export function payOn<Bill extends BillAhead>(
  bills: readonly Bill[],
  { on, amount }: Pick<PlannedMove, "on" | "amount">,
  mayPay: (bill: Bill) => boolean = () => true,
) {
  const { open, out } = openOn(bills, on)
  // Somebody pays this one by hand, so time does not settle the rest of it.
  if (out !== undefined) out.waits = true
  let rest = amount
  for (const bill of open.filter(mayPay)) {
    const taken = Math.min(bill.left, rest)
    bill.left -= taken
    rest -= taken
  }
}

/** A transfer that is planned to a card takes the place of that much of its next bills. */
function lessPlanned(bills: readonly BillAhead[], payments: readonly PlannedMove[]) {
  const left = bills.map((bill) => ({ ...bill }))
  for (const payment of payments) payOn(left, payment)
  return left.filter((bill) => bill.left > 0)
}

/** Everything that will move up to a day, card bills on their due days, in order. */
export function movementsUntil(snapshot: MoneySnapshot, until: DateKey): readonly Movement[] {
  const planned = plannedUntil(snapshot, until)
  const cardBills = cardsIn(snapshot).flatMap((state) => {
    const { account: card } = state
    const payments = planned.filter(({ item }) => item.toAccountId === card.id)
    const bills = lessPlanned(billsOf(state, snapshot, planned, until), payments)
    return bills.map((bill): CardBillMove => {
      const sides = { accountId: bill.paidFromId, toAccountId: card.id }
      const { on, left: amount } = bill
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
