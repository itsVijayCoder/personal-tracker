import type { DateKey } from "@/shared/date"
import type { Item, ItemState, StoredItem } from "./item"
import { changeAhead, firstDate } from "./occurrences"
import { nextOpen, openOccurrences } from "./open"

/**
 * The date from which a change holds: the first one that is open, today or later. What pays somebody
 * back has one day, and can be changed also once that is over.
 */
export const nextToChange = (state: ItemState, today: DateKey): DateKey | null =>
  (state.item.since === null ? undefined : state.item.startsOn) ??
  openOccurrences(state, today, today).find(({ due }) => due === today)?.due ??
  nextOpen(state, today)

/** Whether nothing of it has been due or settled yet, so that it has no past to keep. */
export const neverHappened = (
  { item, settlements, openFrom }: ItemState,
  today: DateKey,
): boolean => settlements.length === 0 && openFrom === undefined && firstDate(item) >= today

export const isSameRule = (a: Item["rule"], b: Item["rule"]): boolean =>
  a.repeats === b.repeats &&
  (a.repeats === "once" || b.repeats === "once" || a.every === b.every) &&
  (!("day" in a) || !("day" in b) || a.day === b.day)

type Figures = Pick<
  Item,
  "amount" | "accountId" | "toAccountId" | "goalId" | "rule" | "isMainIncome" | "trialEnds"
>

/** Whether two items differ in nothing that a past month was worked out from. */
export const hasSameFigures = (a: Figures, b: Figures): boolean =>
  a.amount === b.amount &&
  a.accountId === b.accountId &&
  a.toAccountId === b.toAccountId &&
  a.goalId === b.goalId &&
  a.isMainIncome === b.isMainIncome &&
  a.trialEnds === b.trialEnds &&
  isSameRule(a.rule, b.rule)

/** What an item can be changed to. `startsOn` is the next day on which it happens. */
export type ItemChange = Omit<StoredItem, "id" | "version" | "updatedAt" | "seriesId" | "endsOn">

/**
 * An item as it is after a change, and the one that takes its place from the next date on. There is
 * no second one when the first can hold the change itself: it has no past, or only its name or
 * category is another one. `next` is the date that the change moves, `nextToChange`.
 */
export function changeItem(
  row: StoredItem,
  change: ItemChange,
  { next, isNew, id }: { next: DateKey; isNew: boolean; id: string },
): { changed: StoredItem; started: StoredItem | null } {
  if (isNew) return { changed: { ...row, ...change }, started: null }
  if (change.startsOn === next && hasSameFigures(row, change)) {
    return { changed: { ...row, ...change, startsOn: row.startsOn }, started: null }
  }
  const from = change.startsOn < next ? change.startsOn : next
  const { ended, started } = changeAhead(row, from, id, { ...change, version: 0, updatedAt: 0 })
  return { changed: ended, started }
}
