import { addDays, type DateKey } from "@/shared/date"
import type { Entry } from "./entry"

/** Shops often send a charge a day or two late. */
export const daysLate = 5

/**
 * Whether a charge from the last days of this statement was moved to the next bill. Two statements
 * are further apart than that, so a charge can only have been moved by one of them.
 */
export const movedPast = (
  statementDate: DateKey,
  { date, nextBill }: Pick<Entry, "date" | "nextBill">,
): boolean => nextBill && date <= statementDate && date >= addDays(statementDate, -daysLate)
