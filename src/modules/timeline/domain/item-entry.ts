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

/**
 * The entry that a date of an item makes by itself. What pays somebody back is an entry like any other
 * and points to no plan.
 */
export const entryFor = (
  {
    id: ofItem,
    since,
    entryKind: kind,
    accountId,
    toAccountId,
    categoryId,
    goalId,
    name: note,
  }: Item,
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
    itemId: since === null ? ofItem : null,
  },
  ...{ assumed, beforeCheck: false, toBeforeCheck: false, nextBill: false, notForBill: false },
})
