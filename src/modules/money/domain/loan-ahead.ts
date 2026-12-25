import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { LoanTerms } from "./account"
import { interestSince } from "./interest"
import { loanPayment } from "./loans"
import { nextOn } from "./month-day"

/**
 * Follows a loan through what is planned for it. Each call is one change, in the order of the
 * days, and gives what it really takes: a payment is never more than is owed on its day.
 *
 * `balance` is signed and holds the interest that was added up to `addedUpTo`.
 */
export function followLoan(terms: LoanTerms, balance: Paise, addedUpTo: DateKey) {
  let now = balance
  let from = addedUpTo
  return (on: DateKey, change: Paise): Paise => {
    for (let day = nextOn(terms.paymentDay, from); day <= on; day = nextOn(terms.paymentDay, day)) {
      now -= interestSince(from, Math.max(0, -now), terms)
      from = day
    }
    const taken = change < 0 ? change : loanPayment(now, change)
    now += taken
    return taken
  }
}
