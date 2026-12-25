import type { DateKey } from "@/shared/date"
import {
  balanceOf,
  changeOf,
  countsAfter,
  type Entry,
  withEntryOnBill,
} from "@/modules/money/domain"
import type { AccountState, MoneySnapshot } from "./snapshot"
import { spentToday } from "./spent-today"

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

function apply(snapshot: MoneySnapshot, entry: Entry, sign: 1 | -1): MoneySnapshot {
  const { today, accounts, bills, everydayToday, loweredToday } = snapshot
  const spent = spentToday([entry], snapshot)
  return {
    ...snapshot,
    accounts: accounts.map((state) => onAccount(state, entry, sign, today)),
    bills: bills.map((bill) => withEntryOnBill(bill, entry, sign, today)),
    everydayToday: everydayToday + sign * spent.everydayToday,
    loweredToday: loweredToday + sign * spent.loweredToday,
  }
}

/**
 * The snapshot as it will be once an entry is added, changed or deleted: `before` is taken out and
 * `after` put in. The preview on the Add screen is safe to spend of this.
 */
export function withEntry(
  snapshot: MoneySnapshot,
  { before, after }: { before?: Entry; after?: Entry },
): MoneySnapshot {
  const without = before === undefined ? snapshot : apply(snapshot, before, -1)
  return after === undefined ? without : apply(without, after, 1)
}
