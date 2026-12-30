import type { DateKey } from "@/shared/date"
import { invariant } from "@/shared/invariant"
import {
  type BalanceCheck,
  balanceOf,
  changeOf,
  countsAfter,
  type Entry,
  followBills,
  reopened as billReopened,
  withChange,
} from "@/modules/money/domain"
import type { Item, ItemState, Settlement } from "./item"
import { sidesIn } from "./movements"
import { asItStood, dayOfPlan, paysBackIn, withPaidBack, withPart } from "./paying-back"
import type { AccountState, MoneySnapshot } from "./snapshot"
import { withSpending } from "./spent-today"
import { mainIncomeOf } from "./window"

function onAccount(state: AccountState, entry: Entry, sign: 1 | -1, today: DateKey): AccountState {
  const { account, check, balance, entries } = state
  const change = changeOf(entry, account.id)
  if (change === 0) return state
  if (account.holder === "me" && account.loan !== null) {
    // Interest depends on the day of each payment, so the balance is worked out again.
    const others = entries.filter(({ id }) => id !== entry.id)
    const now = sign === 1 ? [...others, entry] : others
    return { ...state, entries: now, balance: balanceOf(account, check, now, today) }
  }
  const counts = entry.date <= today && countsAfter(check, entry)
  return counts ? { ...state, balance: balance + sign * change } : state
}

/** The accounts as they stand once an entry is added, changed or deleted. */
export function accountsAfter(
  accounts: readonly AccountState[],
  { before, after }: Pick<EntryChange, "before" | "after">,
  today: DateKey,
): readonly AccountState[] {
  return accounts.map((state) => {
    const without = before === undefined ? state : onAccount(state, before, -1, today)
    return after === undefined ? without : onAccount(without, after, 1, today)
  })
}

/** The snapshot with what a change does to the accounts and to what is assumed. */
function applied(
  snapshot: MoneySnapshot,
  { before, after }: Pick<EntryChange, "before" | "after">,
): MoneySnapshot {
  const { today, accounts, assumed } = snapshot
  const others = assumed.filter(({ id }) => id !== before?.id)
  return {
    ...snapshot,
    accounts: accountsAfter(accounts, { before, after }, today),
    assumed: after?.assumed === true ? [...others, after] : others,
  }
}

/** What the app assumes for the bills of cards follows the facts, as it does on the server. */
const followed = (snapshot: MoneySnapshot): MoneySnapshot =>
  snapshot.cards
    .flatMap((facts) => followBills(facts, snapshot.assumed, snapshot.today))
    .reduce(applied, snapshot)

function spentAfter(
  { everydayToday, today }: MoneySnapshot,
  { before, after }: EntryChange,
): MoneySnapshot["everydayToday"] {
  const without = before ? withSpending(everydayToday, before, -1, today) : everydayToday
  return after ? withSpending(without, after, 1, today) : without
}

/** The date of its item that an entry pays. */
const paidDate = (items: readonly ItemState[], { id, itemId }: Entry) =>
  items
    .find(({ item }) => item.id === itemId)
    ?.settlements.find(({ transactionId }) => transactionId === id)?.date

/** Settles one date of an item, whatever was known of it before. */
const settle = (items: readonly ItemState[], settlement: Settlement): readonly ItemState[] =>
  items.map((state) => {
    if (state.item.id !== settlement.itemId) return state
    const others = state.settlements.filter(({ date }) => date !== settlement.date)
    return { ...state, settlements: [...others, settlement] }
  })

/** What it does to those that pay somebody back, which an entry can pay a part of. */
function plansAfter(
  snapshot: MoneySnapshot,
  { before, after, inFull = false }: EntryChange,
): readonly ItemState[] {
  const { items, today } = snapshot
  const { isPerson } = sidesIn(snapshot)
  const pays = after?.itemId && after.date <= today ? after : null
  return items.map((state) => {
    const { item, plan } = state
    const had = before !== undefined && plan?.parts.some(({ id }) => id === before.id) === true
    // One that was moved to another day has another id than its first parts know.
    const has = pays?.itemId === item.id || (had && pays?.itemId === before.itemId)
    if (item.paysBack === null || (!had && !has)) return state
    const by = has ? pays : null
    const now = withPart(state, before ?? null, by)
    const said = dayOfPlan({ was: state, now, by, inFull }, isPerson)
    if (said === null) return now
    const others = now.settlements.filter(({ date }) => date !== said.date)
    return { ...now, settlements: [...others, said] }
  })
}

/** What the change does to the items: a date is opened again, or paid. */
function itemsAfter(snapshot: MoneySnapshot, change: EntryChange): readonly ItemState[] {
  const { due, ...both } = change
  const isOfPlan = (entry: Entry | undefined) =>
    entry !== undefined &&
    snapshot.items.some(({ item, plan }) => {
      // One that goes elsewhere now is still among the parts of what it paid before.
      const isPart =
        entry.itemId === both.before?.itemId && plan?.parts.some(({ id }) => id === entry.id)
      return item.paysBack !== null && (item.id === entry.itemId || isPart === true)
    })
  const [before, after] = [both.before, both.after].map((entry) =>
    isOfPlan(entry) ? undefined : entry,
  )
  if (before === both.before && after === both.after) return settledItems(snapshot, change)
  const items = plansAfter(snapshot, change)
  // The day of a plan that it pays now says nothing of what it paid before.
  const isOfBill = due !== undefined && after === both.after
  return settledItems({ ...snapshot, items }, { before, after, ...(isOfBill && { due }) })
}

/** What it does to those of which one entry pays a whole date. */
function settledItems(
  { items, today }: MoneySnapshot,
  { before, after, due }: EntryChange,
): readonly ItemState[] {
  const known = before && paidDate(items, before)
  // One that is long settled is not in the snapshot, and then `due` says which it was.
  const paidBefore = known ?? (before?.itemId && !after?.itemId ? due : undefined)
  const reopened =
    before?.itemId && paidBefore
      ? settle(items, {
          itemId: before.itemId,
          date: paidBefore,
          result: "reopened",
          transactionId: null,
        })
      : items
  // One with a date ahead has not paid anything yet.
  if (!after?.itemId || after.date > today) return reopened
  const { itemId, id: transactionId } = after
  const isStillPaid = before?.itemId === itemId && known === undefined && due === undefined
  if (isStillPaid) return items
  const state = reopened.find(({ item }) => item.id === itemId)
  if (state === undefined) return reopened

  const date = due ?? (before?.itemId === itemId ? paidBefore : undefined)
  invariant(date !== undefined, "an entry that pays an item without the date it pays")
  const settled = state.settlements.find((settlement) => settlement.date === date)
  invariant(settled?.result !== "paid", "a date that is paid already")
  return settle(reopened, { itemId, date, result: "paid", transactionId })
}

export interface EntryChange {
  before?: Entry | undefined
  after?: Entry | undefined
  /**
   * The date of its item that `after` pays, or that `before` paid when `after` pays none. It may be
   * left out when both pay the same one, or the snapshot has it.
   */
  due?: DateKey
  /** The items of which somebody said that `after` is not for them. */
  notFor?: readonly string[]
  /** `after` takes the place of an assumed payment that is gone already, and is not less. */
  inFull?: boolean
}

/** What somebody said is something else leaves what was planned as it stood, whatever is open. */
function withElse(
  snapshot: MoneySnapshot,
  { before, notFor = [] }: EntryChange,
): readonly ItemState[] {
  const without = before === undefined ? snapshot : withEntry(snapshot, { before })
  const stood = asItStood(without, { today: snapshot.today, notFor })
  return snapshot.items.map((state) => stood.get(state.item.id) ?? state)
}

/**
 * The snapshot as it will be once an entry is added, changed or deleted: `before` is taken out and
 * `after` put in. The preview on the Add screen is safe to spend of this. A bill that it pays is
 * settled in it, and one that it no longer pays is open again, so nothing is counted twice. What is
 * assumed for the bill of a card follows, and what was planned to pay somebody back.
 */
export function withEntry(snapshot: MoneySnapshot, change: EntryChange): MoneySnapshot {
  const { today } = snapshot
  const { notFor = [] } = change
  if (notFor.length > 0) {
    return withEntry({ ...snapshot, items: withElse(snapshot, change) }, { ...change, notFor: [] })
  }
  const now = followed({
    ...applied(snapshot, change),
    cards: snapshot.cards.map((facts) => withChange(facts, change, today)),
    everydayToday: spentAfter(snapshot, change),
  })
  const items = itemsAfter(snapshot, change)
  if (items === snapshot.items) return withPaidBack(now)
  return withPaidBack({ ...now, items, mainIncome: mainIncomeOf(items, snapshot.today) })
}

/** The snapshot once somebody has said of a date of an item that it has not happened yet. */
export function withReopened(
  snapshot: MoneySnapshot,
  { itemId, date }: Pick<Settlement, "itemId" | "date">,
): MoneySnapshot {
  const paidBy = snapshot.items
    .find(({ item }) => item.id === itemId)
    ?.settlements.find((one) => one.date === date)?.transactionId
  const before = snapshot.assumed.find(({ id }) => id === paidBy)
  if (before !== undefined) return withEntry(snapshot, { before })
  const reopened = { itemId, date, result: "reopened", transactionId: null } as const
  const items = settle(snapshot.items, reopened)
  return { ...snapshot, items, mainIncome: mainIncomeOf(items, snapshot.today) }
}

/** The snapshot once a date of an item is known to have come to nothing. */
export function withSkipped(
  snapshot: MoneySnapshot,
  { itemId, date }: Pick<Settlement, "itemId" | "date">,
): MoneySnapshot {
  const skipped = { itemId, date, result: "skipped", transactionId: null } as const
  const items = settle(snapshot.items, skipped)
  return { ...snapshot, items, mainIncome: mainIncomeOf(items, snapshot.today) }
}

/** The same of a bill of a card. What was assumed for it is taken back. */
export const withBillReopened = (
  snapshot: MoneySnapshot,
  { cardId, statementDate }: { cardId: string; statementDate: DateKey },
): MoneySnapshot =>
  followed({
    ...snapshot,
    cards: snapshot.cards.map((facts) =>
      facts.accountId === cardId ? billReopened(facts, statementDate) : facts,
    ),
  })

/** The snapshot once somebody has looked at an account, after everything else that is in it. */
export function withCheck(snapshot: MoneySnapshot, check: BalanceCheck): MoneySnapshot {
  const { accountId, amount, date, checkedAt, ofStatement } = check
  const look = { owed: 0 - amount, date, checkedAt, ofStatement }
  return followed({
    ...snapshot,
    accounts: snapshot.accounts.map((state) => {
      if (state.account.id !== accountId) return state
      return { ...state, check, balance: amount }
    }),
    cards: snapshot.cards.map((facts) =>
      facts.accountId === accountId ? { ...facts, looks: [...facts.looks, look] } : facts,
    ),
  })
}

/** The snapshot as it will be once something new repeats or lies ahead. */
export function withItem(snapshot: MoneySnapshot, item: Item): MoneySnapshot {
  const added = { ...item, paysBack: paysBackIn(snapshot, item) }
  const items = [...snapshot.items, { item: added, settlements: [] }]
  return withPaidBack({ ...snapshot, items, mainIncome: mainIncomeOf(items, snapshot.today) })
}
