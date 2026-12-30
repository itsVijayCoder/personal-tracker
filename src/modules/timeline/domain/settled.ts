import { addDays, type DateKey } from "@/shared/date"
import type { Item, ItemState, StoredSettlement } from "./item"
import { openOccurrences } from "./open"

/**
 * How far back the settled dates of an item are kept in any case, in days: a payment that was only
 * assumed can still be replaced by the real one.
 */
export const settledDays = 62

/** Longer than anything can be undone, as Undo takes the row of a date away and opens it again. */
const forGood = 2 * 86_400_000

/** An item with those of its settlements that can still matter. */
export interface SettledState extends ItemState {
  settlements: readonly StoredSettlement[]
}

/**
 * An item without its long settled past. It starts at the last date that was stored with everything
 * before it settled, and of what is older only the dates that were opened again are kept.
 */
export function settledState(
  item: Item,
  all: readonly StoredSettlement[],
  today: DateKey,
): SettledState {
  const openFrom = all.reduce<DateKey | null>(
    (last, { date, pastSettled }) => (pastSettled && (last === null || date > last) ? date : last),
    null,
  )
  // What pays somebody back has one day only, and a part of it can be corrected however old it is.
  if (openFrom === null || item.paysBack !== null) return { item, settlements: all }
  const recent = addDays(today, -settledDays)
  const from = openFrom < recent ? openFrom : recent
  const settlements = all.filter(({ date, result }) => date >= from || result === "reopened")
  return { item, settlements, openFrom }
}

/** Whether every date before this one is settled, and none of them can be undone any more. */
export const isPastSettled = (state: SettledState, date: DateKey, now: number): boolean =>
  openOccurrences(state, date, addDays(date, -1)).length === 0 &&
  state.settlements.every((one) => one.date >= date || one.updatedAt <= now - forGood)
