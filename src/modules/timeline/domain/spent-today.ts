import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Entry } from "@/modules/money/domain"
import type { MoneySnapshot } from "./snapshot"

type Spent = MoneySnapshot["everydayToday"]

/** The same with an entry of today added, or taken away again with the sign turned round. */
export function withSpending(spent: Spent, entry: Entry, sign: 1 | -1, today: DateKey): Spent {
  const { kind, date, itemId, accountId, amount } = entry
  if (kind !== "out" || date !== today || itemId !== null) return spent
  const { [accountId]: before = 0, ...others } = spent
  const now: Paise = before + sign * amount
  return now === 0 ? others : { ...others, [accountId]: now }
}

/** Today's spending that settled no bill, by the account that paid. */
export const spentToday = (entries: readonly Entry[], today: DateKey): Spent =>
  entries.reduce<Spent>((spent, entry) => withSpending(spent, entry, 1, today), {})
