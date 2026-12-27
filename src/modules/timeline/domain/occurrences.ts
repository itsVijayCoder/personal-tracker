import {
  addDays,
  addMonths,
  type DateKey,
  dayOf,
  daysBetween,
  everyDays,
  everyMonths,
  numberOf,
} from "@/shared/date"
import { invariant } from "@/shared/invariant"
import type { Dated, Item, Rule } from "./item"

type Repeating = Exclude<Rule, { repeats: "once" }>

/** The longest that one of them can last, in days. */
const longest = { week: 7, month: 31, year: 366 } as const

/** No two dates of an item in a row are further apart, in days. */
export const longestGap = (rule: Rule): number =>
  rule.repeats === "once" ? 0 : longest[rule.repeats] * rule.every

/** The day on which an item happens first. Nothing is charged before a trial ends. */
export const firstDate = ({ startsOn, trialEnds }: Dated): DateKey =>
  trialEnds !== null && trialEnds > startsOn ? trialEnds : startsOn

/** Whether a day of the month that is meant, such as the 31st, comes to this day in its month. */
export const fallsOn = (meant: number, date: DateKey): boolean => addMonths(date, 0, meant) === date

/** The first date after so many steps, and all that follow it. */
function datesFrom(first: DateKey, rule: Repeating, steps: number): Iterable<number> {
  if (rule.repeats === "week") {
    const days = rule.every * 7
    return everyDays(addDays(first, steps * days), days)
  }
  const months = rule.every * (rule.repeats === "year" ? 12 : 1)
  // The meant day holds only if this is where it falls in the first month. A trial can end anywhere.
  const isMeantDay = fallsOn(rule.day, first)
  const day = isMeantDay ? rule.day : Number(first.slice(8))
  return everyMonths(addMonths(first, steps * months), months, day)
}

/**
 * Every date on which an item happens, from one day to another, both included. `leaveOut` is asked
 * about each as a number, so that a long history of settled dates costs next to nothing.
 */
export function occurrencesBut(
  item: Dated,
  from: DateKey,
  to: DateKey,
  leaveOut: (day: number) => boolean,
): readonly DateKey[] {
  const { rule, endsOn } = item
  const first = firstDate(item)
  const last = endsOn !== null && endsOn < to ? endsOn : to
  if (rule.repeats === "once") {
    return first >= from && first <= last && !leaveOut(numberOf(first)) ? [first] : []
  }

  invariant(
    Number.isInteger(rule.every) && rule.every > 0,
    "an item repeats every one or more, a whole number",
  )
  // Leaps close to the first date that is wanted, never past it, so an old item costs no more.
  const leap = from > first ? Math.ceil(daysBetween(first, from) / longestGap(rule)) : 0
  const [start, end] = [numberOf(from), numberOf(last)]
  const dates: DateKey[] = []
  for (const day of datesFrom(first, rule, leap)) {
    if (day > end) break
    if (day >= start && !leaveOut(day)) dates.push(dayOf(day))
  }
  return dates
}

/** Every date on which an item happens, settled or not. */
export const occurrences = (item: Dated, from: DateKey, to: DateKey): readonly DateKey[] =>
  occurrencesBut(item, from, to, () => false)

/**
 * Changes an item from its next date on. The old one ends before it and keeps its past, and a new
 * one takes its place in the same series.
 */
export const changeAhead = <Row extends Pick<Item, "id" | "seriesId" | "startsOn" | "endsOn">>(
  item: Row,
  next: DateKey,
  id: string,
  change: Partial<Omit<Row, "id" | "seriesId">>,
): { ended: Row; started: Row } => ({
  ended: { ...item, endsOn: addDays(next, -1) },
  started: { ...item, startsOn: next, ...change, id },
})
