import { addDays, addMonths, type DateKey, daysBetween } from "@/shared/date"
import { invariant } from "@/shared/invariant"
import type { Item, Rule } from "./item"

type Repeating = Exclude<Rule, { repeats: "once" }>

/** The longest that one of them can last, in days. */
const longest = { week: 7, month: 31, year: 366 } as const

/** No two dates of an item in a row are further apart, in days. */
export const longestGap = (rule: Rule): number =>
  rule.repeats === "once" ? 0 : longest[rule.repeats] * rule.every

/** The day on which an item happens first. Nothing is charged before a trial ends. */
export const firstDate = ({ startsOn, trialEnds }: Item): DateKey =>
  trialEnds !== null && trialEnds > startsOn ? trialEnds : startsOn

/** The first date, then the one after it, and so on. Each is counted from the first. */
function dateAfter(first: DateKey, rule: Repeating): (times: number) => DateKey {
  if (rule.repeats === "week") return (times) => addDays(first, times * rule.every * 7)
  const months = rule.every * (rule.repeats === "year" ? 12 : 1)
  // The meant day holds only if this is where it falls in the first month. A trial can end anywhere.
  const isMeantDay = addMonths(first, 0, rule.day) === first
  return (times) => addMonths(first, times * months, isMeantDay ? rule.day : undefined)
}

/** Every date on which an item happens, from one day to another, both included. Settled or not. */
export function occurrences(item: Item, from: DateKey, to: DateKey): readonly DateKey[] {
  const { rule, endsOn } = item
  const first = firstDate(item)
  const last = endsOn !== null && endsOn < to ? endsOn : to
  if (rule.repeats === "once") return first >= from && first <= last ? [first] : []

  invariant(
    Number.isInteger(rule.every) && rule.every > 0,
    "an item repeats every one or more, a whole number",
  )
  const dateOf = dateAfter(first, rule)
  // Leaps close to the first date that is wanted, never past it, so an old item costs no more.
  const leap = Math.ceil(daysBetween(first, from) / longestGap(rule))
  const dates: DateKey[] = []
  let times = Math.max(0, leap)
  for (let date = dateOf(times); date <= last; date = dateOf(++times)) {
    if (date >= from) dates.push(date)
  }
  return dates
}

/**
 * Changes an item from its next date on. The old one ends before it and keeps its past, and a new
 * one takes its place in the same series.
 */
export const changeAhead = (
  item: Item,
  next: DateKey,
  id: string,
  change: Partial<Omit<Item, "id" | "seriesId">>,
): { ended: Item; started: Item } => ({
  ended: { ...item, endsOn: addDays(next, -1) },
  started: { ...item, startsOn: next, ...change, id },
})
