import {
  type Item,
  type SettledState,
  settledState,
  type StoredItem,
} from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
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

/** An item with what became of its dates. */
export const stateOf = (
  { settlements }: Pick<StoredLists, "settlements">,
  row: StoredItem,
  today: DateKey,
): SettledState =>
  settledState(
    itemOf(row),
    settlements.filter(({ itemId }) => itemId === row.id),
    today,
  )
