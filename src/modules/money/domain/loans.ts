import { addMonths, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Loan } from "./account"
import { interestBetween, monthInterest, nextInterest, rateOf } from "./interest"

/** What a payment really takes: never more than is owed. `balance` is signed. */
export const loanPayment = (balance: Paise, payment: Paise): Paise =>
  Math.min(Math.max(0, -balance), payment)

/** A loan as it stands, with the payment that repeats. */
export interface LoanState {
  /** With those that still hold until a day to come. */
  terms: Loan
  /** Above zero, with the interest that was added up to `addedUpTo`. */
  owed: Paise
  addedUpTo: DateKey
  payment: Paise
  /** The day its next open payment is due, also when that has passed. */
  nextPayment: DateKey
}

export type Payoff = {
  /** Without a rate the interest is taken as zero, and the screen has to say so. */
  rateKnown: boolean
} & (
  | { ends: "on"; date: DateKey; months: number; interest: Paise }
  | { ends: "cleared" }
  /** The payment does not cover the interest. `smallest` is the least that would clear it. */
  | { ends: "never"; smallest: Paise }
  /** Not within a hundred years. */
  | { ends: "too-late" }
)
const mostMonths = 1200

/** Months counted from year 0, to compare them. */
const monthOf = (date: DateKey) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7))

/** The days on which interest is added, up to the first by the last terms. A whole month each after it. */
function firstCharges({ terms: loan, addedUpTo }: LoanState) {
  const charges = []
  let from = addedUpTo
  for (;;) {
    const { day, terms } = nextInterest(loan, from)
    charges.push({ month: monthOf(day), from, day, terms })
    if (terms === loan) return charges
    from = day
  }
}

function inMonths(loan: LoanState) {
  const charges = firstCharges(loan)
  const months = charges.map(({ month }) => month)
  return {
    ...{ ...loan, charges, paidFrom: monthOf(loan.nextPayment) },
    ...{ interestFrom: Math.min(...months), wholeAfter: Math.max(...months) },
  }
}
type LoanInMonths = ReturnType<typeof inMonths>

function interestIn(month: number, { owed, terms, charges, wholeAfter }: LoanInMonths): Paise {
  if (month > wholeAfter) return monthInterest(owed, terms)
  return charges
    .filter((charge) => charge.month === month)
    .reduce((sum, one) => sum + interestBetween(one.from, one.day, owed + sum, one.terms), 0)
}

/**
 * The order in which loans get what is left over: the highest rate first, then the one with less on
 * it, then as they stand in the lists. "Make this my plan" and a cleared loan's payment follow it.
 */
export const inPayoffOrder = <L extends Pick<LoanState, "terms" | "owed">>(
  loans: readonly L[],
): readonly L[] => loans.toSorted((a, b) => rateOf(b.terms) - rateOf(a.terms) || a.owed - b.owed)

const allRatesKnown = (loans: readonly LoanState[]) =>
  loans.every(({ terms }) => terms.rateBps !== null)

/**
 * When all loans are gone if the same sum is paid every month: their payments and something extra.
 * What is left over goes on in `inPayoffOrder`, so a cleared loan's payment moves on. What is extra
 * begins with the next payment of the first of them, as "Make this my plan" makes it a part of that.
 *
 * Only this sum moves it. A real payment stays where it is until somebody says otherwise.
 */
export function payoffTogether(all: readonly LoanState[], extra: Paise): Payoff {
  const open = all.filter(({ owed }) => owed > 0)
  const rateKnown = allRatesKnown(open)
  if (open.length === 0) return { ends: "cleared", rateKnown }

  const loans = inPayoffOrder(open).map(inMonths)
  const extraFrom = loans[0]?.paidFrom ?? 0
  const firstPayment = Math.min(...loans.map(({ paidFrom }) => paidFrom))
  let month = Math.min(firstPayment, ...loans.map(({ interestFrom }) => interestFrom))
  let interest = 0

  for (; month < firstPayment + mostMonths; month++) {
    const before = loans.filter(({ owed }) => owed > 0)
    for (const loan of before) {
      const added = interestIn(month, loan)
      loan.owed += added
      interest += added
    }

    const paying = loans.filter(({ paidFrom }) => paidFrom <= month)
    const first = month >= extraFrom ? extra : 0
    let toPay = paying.reduce((sum, { payment }) => sum + payment, first)
    const pay = (loan: LoanInMonths, most: Paise) => {
      const paid = loanPayment(-loan.owed, most)
      loan.owed -= paid
      toPay -= paid
    }
    for (const loan of paying) pay(loan, loan.payment)
    for (const loan of paying) pay(loan, toPay)

    if (loans.every(({ owed }) => owed === 0)) {
      const days = before.map(({ nextPayment, paidFrom, terms }) =>
        addMonths(nextPayment, month - paidFrom, terms.paymentDay),
      )
      const date = days.reduce((last, day) => (day > last ? day : last))
      return { ends: "on", date, months: month - firstPayment + 1, interest, rateKnown }
    }
  }
  return { ends: "too-late", rateKnown }
}

/** The least that brings a loan down, after the interest up to its first payment was added. */
function smallestPayment(loan: LoanInMonths): Paise {
  let { owed } = loan
  for (let month = loan.interestFrom; month <= loan.paidFrom; month++) {
    owed += interestIn(month, { ...loan, owed })
  }
  const rate = rateOf(loan.terms)
  // Where payment and interest are equal, but for rounding: p = (owed − p) × rate / 12.
  let payment = Math.floor((owed * rate) / (120_000 + rate)) + 1
  while (payment <= monthInterest(owed - payment, loan.terms)) payment++
  return payment
}

/** When one loan ends at its own payment. */
export function payoff(loan: LoanState): Payoff {
  if (loan.owed > 0) {
    const smallest = smallestPayment(inMonths(loan))
    if (loan.payment < smallest) {
      return { ends: "never", smallest, rateKnown: allRatesKnown([loan]) }
    }
  }
  return payoffTogether([loan], 0)
}
