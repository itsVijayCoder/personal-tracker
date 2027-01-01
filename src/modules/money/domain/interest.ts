import { addMonths, type DateKey, daysBetween } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Loan, LoanTerms } from "./account"
import { nextOn } from "./month-day"

/** Rates are in hundredths of a percent. */
const wholeRate = 10_000

/** A loan whose rate is not known is charged nothing. */
export const rateOf = ({ rateBps }: LoanTerms): number => rateBps ?? 0

/** From one payment day to the next: a twelfth of the yearly rate, whatever the month's length. */
export const monthInterest = (owed: Paise, terms: LoanTerms): Paise =>
  Math.round((owed * rateOf(terms)) / (wholeRate * 12))

/**
 * What is added for the time from one day to another, on what is owed just before the payment of
 * the second. All but a whole month is charged by the day. Half a paisa is rounded up.
 */
export function interestBetween(from: DateKey, to: DateKey, owed: Paise, terms: LoanTerms): Paise {
  if (addMonths(from, 1) === to) return monthInterest(owed, terms)
  return Math.round((owed * rateOf(terms) * daysBetween(from, to)) / (wholeRate * 365))
}

/**
 * The next day after `from` on which interest is added, and the terms that hold then. Where payment
 * days are left out before it, as those terms begin later, the day of a change is one as well. So
 * what is borrowed or paid in that time counts from its own day.
 */
export function nextInterest(
  loan: Loan,
  from: DateKey,
  change?: DateKey,
): { day: DateKey; terms: LoanTerms } {
  const dayIn = ({ paymentDay, since }: Loan | Loan["earlier"][number]) => {
    const next = nextOn(paymentDay, from)
    if (since === null || since <= from) return next
    return since > next && change !== undefined && change > from && change < since ? change : since
  }
  for (const terms of loan.earlier) {
    const day = dayIn(terms)
    if (day <= terms.until) return { day, terms }
  }
  return { day: dayIn(loan), terms: loan }
}
