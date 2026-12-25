import { addMonths, type DateKey, daysBetween } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { LoanTerms } from "./account"
import { nextOn } from "./month-day"

/** Rates are in hundredths of a percent. */
const wholeRate = 10_000

/** A loan whose rate is not known is charged nothing. */
export const rateOf = ({ rateBps }: LoanTerms): number => rateBps ?? 0

/** From one payment day to the next: a twelfth of the yearly rate, whatever the month's length. */
export const monthInterest = (owed: Paise, terms: LoanTerms): Paise =>
  Math.round((owed * rateOf(terms)) / (wholeRate * 12))

/**
 * What is added on the next payment day after `from`, on what is owed just before that day's
 * payment. A part month is charged by the day. Half a paisa is rounded up.
 */
export function interestSince(from: DateKey, owed: Paise, terms: LoanTerms): Paise {
  if (addMonths(from, 0, terms.paymentDay) === from) return monthInterest(owed, terms)
  const days = daysBetween(from, nextOn(terms.paymentDay, from))
  return Math.round((owed * rateOf(terms) * days) / (wholeRate * 365))
}

/** The last day on which interest was added, or the day of the check when none was since. */
export function interestAddedUpTo(terms: LoanTerms, checked: DateKey, today: DateKey): DateKey {
  const last = addMonths(nextOn(terms.paymentDay, today), -1)
  return last > checked ? last : checked
}
