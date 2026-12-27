import * as z from "zod"
import { addDays, type DateKey, dateKey, daysBetween } from "@/shared/date"
import { id } from "@/shared/id"
import type { WeekOfUse } from "./item"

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
