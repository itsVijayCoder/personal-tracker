import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { changeOf } from "@/modules/money/domain"
import type { Item } from "./item"
import { plannedUntil, sidesIn } from "./movements"
import { takenAsPaid } from "./open"
import { leftToPayBack, withPaidBack } from "./paying-back"
import type { MoneySnapshot } from "./snapshot"

/** A date of an item that has passed, and that is taken as paid without a question. */
export interface AssumedPayment {
  item: Item
  due: DateKey
  /** That of the item, but never more than is owed on a loan, or is still to be paid back. */
  amount: Paise
}

/** Whether it pays what is open with somebody, and no more. */
const isCapped = ({ item }: AssumedPayment): boolean => (item.paysBack ?? 0) > 0

/** Each once those before it are paid, as they may leave less to pay back, or nothing. */
function inTurn(
  { today, ...facts }: MoneySnapshot,
  payments: readonly AssumedPayment[],
): readonly AssumedPayment[] {
  if (!payments.some(isCapped)) return payments
  let { items, accounts } = facts
  return payments.flatMap((payment) => {
    const { item, due } = payment
    const { id, entryKind: kind, accountId, toAccountId } = item
    const left = isCapped(payment)
      ? leftToPayBack(withPaidBack({ items, accounts, today }), id)
      : null
    const amount = left ?? payment.amount
    if (amount === 0) return []
    accounts = accounts.map((state) => ({
      ...state,
      balance: state.balance + changeOf({ kind, accountId, toAccountId, amount }, state.account.id),
    }))
    const paid = { itemId: id, date: due, result: "paid", transactionId: null } as const
    items = items.map((state) =>
      state.item.id === id ? { ...state, settlements: [...state.settlements, paid] } : state,
    )
    return [{ ...payment, amount }]
  })
}

/**
 * What time has settled by today, the oldest first. A loan that is cleared takes nothing more. On one
 * day what pays somebody back comes last, as it is what is still open then.
 */
export function assumedPayments(snapshot: MoneySnapshot): readonly AssumedPayment[] {
  const sides = sidesIn(snapshot)
  const taken = new Map(
    snapshot.items.map((state) => [
      state.item.id,
      new Set(takenAsPaid(state, sides, snapshot.today)),
    ]),
  )
  const payments = plannedUntil(snapshot, snapshot.today)
    .filter(({ item, due }) => taken.get(item.id)?.has(due))
    .map(({ item, due, amount }) => ({ item, due, amount }))
    .sort((a, b) => Number(isCapped(a)) - Number(isCapped(b)))
    .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0))
  return inTurn(snapshot, payments)
}
