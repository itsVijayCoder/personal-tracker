import { addDays, type DateKey, numberOf } from "@/shared/date"
import type { Dated, Item, ItemState, Settlement } from "./item"
import { firstDate, longestGap, occurrencesBut } from "./occurrences"

/** An item with what became of its dates. */
type DatedState = Omit<ItemState, "item"> & {
  item: Dated & Partial<Pick<Item, "amount" | "since">>
}

export interface OpenOccurrence {
  due: DateKey
  /** The day it counts on: today, when it is overdue. */
  on: DateKey
  /**
   * Time does not settle it, as somebody said that it has not happened yet, or as it is to pay
   * somebody back.
   */
  reopened: boolean
}

/**
 * What is not settled yet, oldest first, with everything that is overdue. One that has nothing left
 * to pay is not open.
 */
export function openOccurrences(
  { item, settlements, ended, openFrom = item.startsOn }: DatedState,
  today: DateKey,
  to: DateKey,
): readonly OpenOccurrence[] {
  if (item.amount === 0 || ended) return []
  const results = new Map<number, Settlement["result"]>()
  for (const { date, result } of settlements) results.set(numberOf(date), result)
  const isSettled = (day: number) => {
    const result = results.get(day)
    return result === "paid" || result === "skipped"
  }
  const before = settlements
    .filter(({ date, result }) => result === "reopened" && date < openFrom && date <= to)
    .map(({ date }) => date)
    .filter((date) => occurrencesBut(item, date, date, () => false).length > 0)
    .sort()
  return [...before, ...occurrencesBut(item, openFrom, to, isSettled)].map((due) => ({
    due,
    on: due < today ? today : due,
    reopened: results.get(numberOf(due)) === "reopened" || (item.since ?? null) !== null,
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

/** The next date after `after` and after all that is settled: from it on it can be something else. */
export const nextNew = (state: DatedState, after: DateKey): DateKey | null => {
  const settled = state.settlements.filter(({ result }) => result !== "reopened")
  return nextOpen(
    state,
    settled.reduce((last, { date }) => (date > last ? date : last), after),
  )
}

/** Whether it has a date to come, or one that is still waiting. */
export const stillHappens = (state: DatedState, today: DateKey): boolean =>
  openOccurrences(state, today, today).length > 0 || nextOpen(state, today) !== null

/** What the rules ask about an account by its id. */
export interface Sides {
  /** It is part of safe to spend. */
  counts: (accountId: string) => boolean
  isPerson: (accountId: string) => boolean
}

/** Whether somebody else is to pay. No figure counts on it, whatever its day, until it is there. */
export const isFromPerson = (
  { entryKind, accountId }: Pick<Item, "entryKind" | "accountId">,
  { isPerson }: Pick<Sides, "isPerson">,
): boolean => entryKind === "move" && isPerson(accountId)

/**
 * Whether money comes in, from outside, from a person, or from an account that does not count into
 * one that does. It is never taken as arrived until somebody says so.
 */
export const mustBeConfirmed = (item: Item, sides: Sides): boolean => {
  const { entryKind, accountId, toAccountId } = item
  const { counts } = sides
  return (
    entryKind === "in" ||
    isFromPerson(item, sides) ||
    (toAccountId !== null && counts(toAccountId) && !counts(accountId))
  )
}

/** The dates that are settled as paid without a question, from the day after each was due. */
export const takenAsPaid = (state: ItemState, sides: Sides, today: DateKey): readonly DateKey[] =>
  mustBeConfirmed(state.item, sides)
    ? []
    : openOccurrences(state, today, today)
        .filter(({ due, reopened }) => due < today && !reopened)
        .map(({ due }) => due)
