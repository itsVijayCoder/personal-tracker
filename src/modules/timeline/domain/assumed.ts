import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Item } from "./item"
import { countedIn, plannedUntil } from "./movements"
import { takenAsPaid } from "./open"
import type { MoneySnapshot } from "./snapshot"

/** A date of an item that has passed, and that is taken as paid without a question. */
export interface AssumedPayment {
  item: Item
  due: DateKey
  /** That of the item, but never more than is owed on a loan. */
  amount: Paise
}

/** What time has settled by today, the oldest first. A loan that is cleared takes nothing more. */
export function assumedPayments(snapshot: MoneySnapshot): readonly AssumedPayment[] {
  const counts = countedIn(snapshot)
  const taken = new Map(
    snapshot.items.map((state) => [
      state.item.id,
      new Set(takenAsPaid(state, counts, snapshot.today)),
    ]),
  )
  return plannedUntil(snapshot, snapshot.today)
    .filter(({ item, due }) => taken.get(item.id)?.has(due))
    .map(({ item, due, amount }) => ({ item, due, amount }))
    .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0))
}
