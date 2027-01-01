import * as z from "zod"
import { addDays, type DateKey, dateKey, daysBetween } from "@/shared/date"
import { id } from "@/shared/id"
import { type Paise, rupees } from "@/shared/money"
import { monthlyPrice } from "./horizon-sky"
import type { Item, WeekOfUse } from "./item"

const aMonday: DateKey = "2024-01-01"

/** The first day of the week that a day is in. */
export function mondayOf(date: DateKey): DateKey {
  const since = daysBetween(aMonday, date) % 7
  return addDays(date, since < 0 ? -since - 7 : -since)
}

/** How often it was used in the week of a day. One that nobody has counted has no row yet. */
export function usesIn(uses: readonly WeekOfUse[], date: DateKey): WeekOfUse {
  const weekOf = mondayOf(date)
  return uses.find((week) => week.weekOf === weekOf) ?? { weekOf, count: 0, version: 0 }
}

const weeksLately = 4
/** With fewer weeks known, nobody can say how much something is used. */
const weeksNeeded = 3

/**
 * How often something was used in the last four weeks: the finished ones that are known, scaled up to
 * four, and this one so far. Null until enough is known. A week that nobody counted is not one
 * without a use.
 */
export function usesLately(uses: readonly WeekOfUse[], today: DateKey): number | null {
  const monday = mondayOf(today)
  const first = addDays(monday, -7 * weeksLately)
  const finished = uses.filter(({ weekOf }) => weekOf >= first && weekOf < monday)
  if (finished.length < weeksNeeded) return null
  const used = finished.reduce((sum, { count }) => sum + count, 0)
  return Math.round((used * weeksLately) / finished.length) + usesIn(uses, today).count
}

/**
 * What one use costs, by the price of a month: to the rupee, and to the paisa below one. Null
 * without a use, and for what is paid once, as that has no price of a month.
 */
export function costPerUse(item: Pick<Item, "amount" | "rule">, uses: number | null): Paise | null {
  if (uses === null || uses === 0 || item.rule.repeats === "once") return null
  const cost = monthlyPrice(item) / uses
  const step = cost < rupees(1) ? 1 : rupees(1)
  return Math.max(1, Math.round(cost / step)) * step
}

/**
 * How often a subscription was used in one week, all of it. A sum and not one more, so that sending
 * it again after a lost answer counts nothing twice.
 */
export const useInput = z
  .strictObject({
    itemId: id,
    weekOf: dateKey,
    count: z.int().min(0).max(999),
    /** That of the count which was seen, 0 for a week without one. */
    version: z.int().min(0),
  })
  .refine(({ weekOf }) => mondayOf(weekOf) === weekOf, {
    path: ["weekOf"],
    error: "A week begins on Monday.",
  })
export type UseInput = z.infer<typeof useInput>
