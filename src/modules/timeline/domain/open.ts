import { addDays, type DateKey } from "@/shared/date"
import type { Item, ItemState } from "./item"
import { firstDate, longestGap, occurrences } from "./occurrences"

export interface OpenOccurrence {
  due: DateKey
  /** The day it counts on: today, when it is overdue. */
  on: DateKey
  /** Somebody said that it has not happened yet, so time does not settle it. */
  reopened: boolean
}

/** What is not settled yet, oldest first, with everything that is overdue. */
export function openOccurrences(
  { item, settlements }: ItemState,
  today: DateKey,
  to: DateKey,
): readonly OpenOccurrence[] {
  const results = new Map(settlements.map(({ date, result }) => [date, result]))
  return occurrences(item, item.startsOn, to).flatMap((due) => {
    const result = results.get(due)
    if (result === "paid" || result === "skipped") return []
    return [{ due, on: due < today ? today : due, reopened: result === "reopened" }]
  })
}

/** The next date that is not settled, tomorrow or later. */
export function nextOpen(state: ItemState, today: DateKey): DateKey | null {
  const { item, settlements } = state
  const first = firstDate(item)
  const settledAhead = settlements.filter(({ date }) => date > today).length
  const until = addDays(first > today ? first : today, longestGap(item.rule) * (settledAhead + 1))
  return openOccurrences(state, today, until).find(({ due }) => due > today)?.due ?? null
}

/**
 * Whether money comes in, from outside or from an account that does not count into one that does.
 * It is never taken as arrived until somebody says so. `counts` says what is part of safe to spend.
 */
export const mustBeConfirmed = (
  { entryKind, accountId, toAccountId }: Item,
  counts: (accountId: string) => boolean,
): boolean =>
  entryKind === "in" || (toAccountId !== null && counts(toAccountId) && !counts(accountId))

/** The dates that are settled as paid without a question, from the day after each was due. */
export const takenAsPaid = (
  state: ItemState,
  counts: (accountId: string) => boolean,
  today: DateKey,
): readonly DateKey[] =>
  mustBeConfirmed(state.item, counts)
    ? []
    : openOccurrences(state, today, today)
        .filter(({ due, reopened }) => due < today && !reopened)
        .map(({ due }) => due)
