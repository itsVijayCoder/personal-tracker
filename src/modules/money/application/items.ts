import {
  type Item,
  type Part,
  type SettledState,
  settledState,
  type StoredItem,
} from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import type { StoredEntry } from "../domain"
import type { StoredLists } from "./ports"

/** An item as the rules know it. */
export function itemOf(row: StoredItem): Item {
  const { id, seriesId, entryKind, label, accountId, toAccountId, goalId, name, amount } = row
  const { categoryId, rule, startsOn, endsOn, isMainIncome, trialEnds, paysBack } = row
  return {
    ...{ id, seriesId, entryKind, label, accountId, toAccountId, goalId, name, amount },
    ...{ categoryId, rule, startsOn, endsOn, isMainIncome, trialEnds, paysBack },
  }
}

/** What was said to pay a plan, also before it was moved to another day. */
export function partsOf(
  { items, parts }: Pick<StoredLists, "items" | "parts">,
  { seriesId, paysBack }: StoredItem,
): readonly StoredEntry[] {
  if (paysBack === null || parts.length === 0) return []
  const ids = new Set(items.flatMap((one) => (one.seriesId === seriesId ? [one.id] : [])))
  return parts.filter(({ itemId }) => ids.has(itemId ?? ""))
}

const asPart = ({ id, accountId, toAccountId, amount }: StoredEntry): Part => ({
  ...{ id, accountId, toAccountId, amount },
})

/** An item with what became of its dates. */
export const stateOf = (
  { items, settlements, parts }: Pick<StoredLists, "items" | "settlements" | "parts">,
  row: StoredItem,
  today: DateKey,
): SettledState => ({
  ...settledState(
    itemOf(row),
    settlements.filter(({ itemId }) => itemId === row.id),
    today,
  ),
  ...(row.paysBack !== null && {
    plan: { amount: row.amount, parts: partsOf({ items, parts }, row).map(asPart) },
  }),
})
