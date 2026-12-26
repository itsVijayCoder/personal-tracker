import { addDays, type DateKey, numberOf } from "@/shared/date"
import type { Dated, Item, ItemState, Settlement } from "./item"
import { firstDate, longestGap, occurrencesBut } from "./occurrences"

/** An item with what became of its dates. */
type DatedState = Pick<ItemState, "settlements"> & { item: Dated }

export interface OpenOccurrence {
  due: DateKey
  /** The day it counts on: today, when it is overdue. */
  on: DateKey
  /** Somebody said that it has not happened yet, so time does not settle it. */
  reopened: boolean
}

/** What is not settled yet, oldest first, with everything that is overdue. */
export function openOccurrences(
  { item, settlements }: DatedState,
  today: DateKey,
  to: DateKey,
): readonly OpenOccurrence[] {
  const results = new Map<number, Settlement["result"]>()
  for (const { date, result } of settlements) results.set(numberOf(date), result)
  const isSettled = (day: number) => {
    const result = results.get(day)
    return result === "paid" || result === "skipped"
  }
  return occurrencesBut(item, item.startsOn, to, isSettled).map((due) => ({
    due,
    on: due < today ? today : due,
    reopened: results.get(numberOf(due)) === "reopened",
  }))
}

/** The next date that is not settled, tomorrow or later. */
export function nextOpen(state: DatedState, today: DateKey): DateKey | null {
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
