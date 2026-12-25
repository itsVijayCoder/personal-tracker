import { addMonths, type DateKey } from "@/shared/date"
import type { Entry } from "./entry"

/**
 * Whether a charge of this statement's month was moved to the next bill.
 *
 * Statement days run from 1 to 28, so the statement before is exactly a month earlier.
 */
export const movedPast = (
  statementDate: DateKey,
  { date, nextBill }: Pick<Entry, "date" | "nextBill">,
): boolean => nextBill && date <= statementDate && date > addMonths(statementDate, -1)
