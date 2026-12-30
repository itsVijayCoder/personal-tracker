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
  /** What else is planned to it (above zero) and out of it after today, by its days. */
  others?: readonly LoanMove[]
}

/** What one entry does to a loan, on its day. */
export interface LoanMove {
  on: DateKey
  change: Paise
}

/** Whether something is owed on a loan, or will be, as more is moved out of it. */
export const isOwed = ({ owed, others = [] }: Pick<LoanState, "owed" | "others">): boolean =>
  owed > 0 || others.some(({ change }) => change < 0)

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
export const mostMonths = 1200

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
  const others = loan.others ?? []
  return {
    ...{ ...loan, charges, others, paidFrom: monthOf(loan.nextPayment) },
    ...{ interestFrom: Math.min(...months), wholeAfter: Math.max(...months) },
    /** How many of the others have happened, and the last day on which it was cleared. */
    ...{ happened: 0, goneOn: loan.addedUpTo },
    lastBorrowed: others.findLastIndex(({ change }) => change < 0),
  }
}
type LoanInMonths = ReturnType<typeof inMonths>

/** Whether anything is still owed on it, or will be, in the middle of the sum. */
const isOpen = ({ owed, happened, lastBorrowed }: LoanInMonths) =>
  owed > 0 || happened <= lastBorrowed

function pay(loan: LoanInMonths, most: Paise, day: () => DateKey): Paise {
  const paid = loanPayment(-loan.owed, most)
  loan.owed -= paid
  if (paid > 0 && loan.owed === 0) loan.goneOn = day()
  return paid
}

/** Lets the others happen for as long as they come before something. */
function othersOf(loan: LoanInMonths, isBefore: (move: LoanMove) => boolean): void {
  for (;;) {
    const move = loan.others[loan.happened]
    if (move === undefined || !isBefore(move)) return
    loan.happened++
    if (move.change < 0) loan.owed -= move.change
    else pay(loan, move.change, () => move.on)
  }
}

const paymentDayIn = (month: number, { nextPayment, paidFrom, terms }: LoanInMonths): DateKey =>
  addMonths(nextPayment, month - paidFrom, terms.paymentDay)

/** Takes a loan up to its payment of a month, and gives the interest that is added on the way. */
function upToPayment(month: number, loan: LoanInMonths): Paise {
  let interest = 0
  const add = (more: Paise) => {
    loan.owed += more
    interest += more
  }
  if (month > loan.wholeAfter) {
    othersOf(loan, ({ on }) => on < paymentDayIn(month, loan))
    add(monthInterest(loan.owed, loan.terms))
  }
  for (const { month: its, from, day, terms } of loan.charges) {
    if (its !== month) continue
    othersOf(loan, ({ on }) => on < day)
    add(interestBetween(from, day, loan.owed, terms))
  }
  // On one day a loan grows first, and is paid after that.
  othersOf(loan, ({ on, change }) => {
    const day = paymentDayIn(month, loan)
    return on < day || (on === day && change < 0)
  })
  return interest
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
  const open = inPayoffOrder(all.filter(isOwed)).map(inMonths)
  const rateKnown = allRatesKnown(open)
  if (open.length === 0) return { ends: "cleared", rateKnown }

  const extraFrom = open[0]?.paidFrom ?? 0
  const firstPayment = Math.min(...open.map(({ paidFrom }) => paidFrom))
  const firstOthers = open.flatMap(({ others }) => others.slice(0, 1).map(({ on }) => monthOf(on)))
  let month = Math.min(firstPayment, ...firstOthers, ...open.map((loan) => loan.interestFrom))
  let interest = 0

  for (; month < firstPayment + mostMonths; month++) {
    for (const loan of open) interest += upToPayment(month, loan)

    const paying = open.filter(({ paidFrom }) => paidFrom <= month)
    const first = month >= extraFrom ? extra : 0
    let toPay = paying.reduce((sum, { payment }) => sum + payment, first)
    const payNow = (loan: LoanInMonths, most: Paise) => {
      toPay -= pay(loan, most, () => paymentDayIn(month, loan))
    }
    for (const loan of paying) payNow(loan, loan.payment)
    for (const loan of paying) payNow(loan, toPay)
    for (const loan of open) othersOf(loan, ({ on }) => monthOf(on) <= month)

    if (!open.some(isOpen)) {
      const date = open.map(({ goneOn }) => goneOn).reduce((last, on) => (on > last ? on : last))
      const months = Math.max(1, month - firstPayment + 1)
      return { ends: "on", date, months, interest, rateKnown }
    }
  }
  return { ends: "too-late", rateKnown }
}

/** The least that brings a loan down by itself, after the interest up to its first payment was added. */
function smallestPayment(loan: LoanState): Paise {
  const first = inMonths({ ...loan, others: [] })
  for (let month = first.interestFrom; month <= first.paidFrom; month++) upToPayment(month, first)
  const { owed } = first
  const rate = rateOf(loan.terms)
  // Where payment and interest are equal, but for rounding: p = (owed − p) × rate / 12.
  let payment = Math.floor((owed * rate) / (120_000 + rate)) + 1
  while (payment <= monthInterest(owed - payment, loan.terms)) payment++
  return payment
}

/** When one loan ends at its own payment, with what else is planned for it. */
export function payoff(loan: LoanState): Payoff {
  const { owed, payment, others = [] } = loan
  if (owed <= 0 || payment >= smallestPayment(loan)) return payoffTogether([loan], 0)
  const never = (smallest: Paise): Payoff => {
    return { ends: "never", smallest, rateKnown: allRatesKnown([loan]) }
  }
  if (others.length === 0) return never(smallestPayment(loan))

  // The others can clear it all the same, or make it grow. So the payments are tried out.
  const at = (tried: Paise) => payoffTogether([{ ...loan, payment: tried }], 0)
  const alone = at(payment)
  if (alone.ends !== "too-late") return alone
  const all = others.reduce((sum, { change }) => sum + Math.abs(change), 2 * owed)
  if (at(all).ends === "too-late") return alone
  let [tooLittle, enough] = [payment, all]
  while (enough - tooLittle > 1) {
    const half = Math.floor((tooLittle + enough) / 2)
    if (at(half).ends === "too-late") tooLittle = half
    else enough = half
  }
  return never(enough)
}
