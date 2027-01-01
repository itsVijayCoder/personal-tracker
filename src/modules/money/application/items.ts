import {
  type Item,
  type MoneySnapshot,
  type SettledState,
  settledState,
  type StoredItem,
} from "@/modules/timeline/domain"
import { type DateKey, todayIn } from "@/shared/date"
import type { StoredLists } from "./ports"

/** An item as the rules know it. */
export function itemOf(row: StoredItem): Item {
  const { id, seriesId, entryKind, label, accountId, toAccountId, goalId, name, amount } = row
  const { categoryId, rule, startsOn, endsOn, isMainIncome, trialEnds, since } = row
  return {
    ...{ id, seriesId, entryKind, label, accountId, toAccountId, goalId, name, amount },
    ...{ categoryId, rule, startsOn, endsOn, isMainIncome, trialEnds, since },
  }
}

/**
 * An item with what became of its dates. What pays somebody back knows of none: an Undo can bring it
 * back after a date was settled of what it had become.
 */
export const stateOf = (
  { settlements }: Pick<StoredLists, "settlements">,
  row: StoredItem,
  today: DateKey,
): SettledState => {
  const own = row.since === null ? settlements.filter(({ itemId }) => itemId === row.id) : []
  // All of the lists, which have an older one when that is what changes.
  return { ...settledState(itemOf(row), own, today), settlements: own }
}

/** What was planned to pay somebody back, with the payments since. No payments when none of it goes on. */
export function plansIn({
  items,
  payments,
  settings,
}: Pick<StoredLists, "items" | "payments" | "settings">): Pick<
  MoneySnapshot,
  "plans" | "payments"
> {
  const plans = items.flatMap((row) => {
    const { id, seriesId, accountId, toAccountId, amount, startsOn, since, status, updatedAt } = row
    if (since === null) return []
    // Nothing changes one that has ended, so that was the last time.
    const until = status === "ended" ? updatedAt : null
    return [{ id, seriesId, accountId, toAccountId, amount, startsOn, since, until }]
  })
  if (plans.every(({ until }) => until !== null)) return { plans, payments: [] }
  return {
    plans,
    payments: payments.flatMap(({ id, kind, accountId, toAccountId, amount, personSince }) => {
      if (personSince === null) return []
      const when = { since: personSince, on: todayIn(personSince, settings.timeZone) }
      return [{ id, kind, accountId, toAccountId, amount, ...when }]
    }),
  }
}
