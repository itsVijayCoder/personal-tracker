import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Loan } from "./account"
import type { BalanceCheck } from "./balance"
import { interestBetween, nextInterest } from "./interest"
import { loanPayment } from "./loans"

/** What a loan holds, signed, and up to which day its interest is in it. */
interface Standing {
  balance: Paise
  from: DateKey
}

/** The same with the interest that is added up to a day. */
function grownTo(loan: Loan, { balance, from }: Standing, on: DateKey): Standing {
  const { day, terms } = nextInterest(loan, from)
  if (day > on) return { balance, from }
  const interest = interestBetween(from, day, Math.max(0, -balance), terms)
  return grownTo(loan, { balance: balance - interest, from: day }, on)
}

/**
 * Follows a loan through what is planned for it. Each call is one change, in the order of the
 * days, and gives what it really takes: a payment is never more than is owed on its day.
 *
 * `balance` is signed and holds the interest that was added up to `addedUpTo`.
 */
export function followLoan(loan: Loan, balance: Paise, addedUpTo: DateKey) {
  let now: Standing = { balance, from: addedUpTo }
  return (on: DateKey, change: Paise): Paise => {
    const { balance, from } = grownTo(loan, now, on)
    const taken = change < 0 ? change : loanPayment(balance, change)
    now = { balance: balance + taken, from }
    return taken
  }
}

/** What one entry does to a loan, on its day. */
export interface LoanMove {
  on: DateKey
  change: Paise
}

/**
 * The least that was owed on a loan at the end of any day since `since`, with everything that moved
 * after its check. A payment that was missed on that day takes no more than this, as what was paid
 * since came in its place.
 */
export function leastOwed(
  loan: Loan,
  check: Pick<BalanceCheck, "amount" | "date">,
  moves: readonly LoanMove[],
  since: DateKey,
): Paise {
  let now: Standing = { balance: check.amount, from: check.date }
  let least = Number.POSITIVE_INFINITY
  // The day itself is looked at, also when nothing moved on it.
  const all = [...moves, { on: since, change: 0 }].toSorted((a, b) => (a.on < b.on ? -1 : 1))
  all.forEach(({ on, change }, index) => {
    const { balance, from } = grownTo(loan, now, on)
    now = { balance: balance + change, from }
    if (on >= since && all[index + 1]?.on !== on) least = Math.min(least, -now.balance)
  })
  return Math.max(0, least)
}
