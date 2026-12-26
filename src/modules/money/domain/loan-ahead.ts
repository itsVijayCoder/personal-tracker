import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Loan } from "./account"
import { interestBetween, nextInterest } from "./interest"
import { loanPayment } from "./loans"

/**
 * Follows a loan through what is planned for it. Each call is one change, in the order of the
 * days, and gives what it really takes: a payment is never more than is owed on its day.
 *
 * `balance` is signed and holds the interest that was added up to `addedUpTo`.
 */
export function followLoan(loan: Loan, balance: Paise, addedUpTo: DateKey) {
  let now = balance
  let from = addedUpTo
  return (on: DateKey, change: Paise): Paise => {
    let next = nextInterest(loan, from)
    while (next.day <= on) {
      now -= interestBetween(from, next.day, Math.max(0, -now), next.terms)
      from = next.day
      next = nextInterest(loan, from)
    }
    const taken = change < 0 ? change : loanPayment(now, change)
    now += taken
    return taken
  }
}
