import type { DateKey } from "@/shared/date"
import { invariant } from "@/shared/invariant"
import {
  balanceOf,
  changeOf,
  countsAfter,
  type Entry,
  withEntryOnBill,
} from "@/modules/money/domain"
import type { Item, ItemState, Settlement } from "./item"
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

function apply(snapshot: MoneySnapshot, entry: Entry, sign: 1 | -1): MoneySnapshot {
  const { today, bills, assumed, everydayToday } = snapshot
  const others = assumed.filter(({ id }) => id !== entry.id)
  return {
    ...snapshot,
    assumed: sign === 1 && entry.assumed ? [...others, entry] : others,
    bills: bills.map((bill) => withEntryOnBill(bill, entry, sign, today)),
    everydayToday: withSpending(everydayToday, entry, sign, today),
  }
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

/** What the change does to the items: a date is opened again, or paid. */
function itemsAfter(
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
  before?: Entry
  after?: Entry
  /**
   * The date of its item that `after` pays, or that `before` paid when `after` pays none. It may be
   * left out when both pay the same one, or the snapshot has it.
   */
  due?: DateKey
}

/**
 * The snapshot as it will be once an entry is added, changed or deleted: `before` is taken out and
 * `after` put in. The preview on the Add screen is safe to spend of this. A bill that it pays is
 * settled in it, and one that it no longer pays is open again, so nothing is counted twice.
 */
export function withEntry(snapshot: MoneySnapshot, change: EntryChange): MoneySnapshot {
  const { before, after } = change
  const without = before === undefined ? snapshot : apply(snapshot, before, -1)
  const spent = after === undefined ? without : apply(without, after, 1)
  const now = { ...spent, accounts: accountsAfter(snapshot.accounts, change, snapshot.today) }
  const items = itemsAfter(snapshot, change)
  if (items === snapshot.items) return now
  return { ...now, items, mainIncome: mainIncomeOf(items, snapshot.today) }
}

/** The snapshot as it will be once something new repeats or lies ahead. */
export function withItem(snapshot: MoneySnapshot, item: Item): MoneySnapshot {
  const items = [...snapshot.items, { item, settlements: [] }]
  return { ...snapshot, items, mainIncome: mainIncomeOf(items, snapshot.today) }
}
