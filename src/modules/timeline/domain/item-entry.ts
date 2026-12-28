import type { Entry } from "@/modules/money/domain"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Item } from "./item"

interface Known {
  id: string
  amount: Paise
  date: DateKey
  now: number
  assumed?: boolean
}

/** The entry that a date of an item makes by itself. */
export const entryFor = (
  { id: itemId, entryKind: kind, accountId, toAccountId, categoryId, goalId, name: note }: Item,
  { id, amount, date, now: enteredAt, assumed = false }: Known,
): Entry => ({
  ...{
    id,
    kind,
    accountId,
    toAccountId,
    amount,
    date,
    enteredAt,
    note,
    categoryId,
    goalId,
    itemId,
  },
  ...{ assumed, beforeCheck: false, toBeforeCheck: false, nextBill: false, notForBill: false },
})
