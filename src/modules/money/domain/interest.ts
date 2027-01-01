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
 * The next day after `from` on which interest is added, and the terms that hold then. Terms go on
 * until the next ones begin, also while nothing is paid. New ones always begin after the day on which
 * somebody gives them, so they never move what was added before.
 */
export function nextInterest(loan: Loan, from: DateKey): { day: DateKey; terms: LoanTerms } {
  const dayIn = ({ paymentDay, since }: Loan["earlier"][number]) =>
    since !== null && since > from ? since : nextOn(paymentDay, from)
  for (const [index, terms] of loan.earlier.entries()) {
    const day = dayIn(terms)
    const { since } = loan.earlier[index + 1] ?? loan
    if (since !== null && day < since) return { day, terms }
  }
  return { day: dayIn(loan), terms: loan }
}

/** The last day on which interest was added, or the day of the check when none was since. */
export function interestAddedUpTo(loan: Loan, checked: DateKey, today: DateKey): DateKey {
  let last = checked
  for (let { day } = nextInterest(loan, last); day <= today; { day } = nextInterest(loan, last)) {
    last = day
  }
  return last
}
