import { addMonths, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Loan } from "./account"
import { interestBetween, monthInterest, nextInterest, rateOf } from "./interest"
import { type LoanMove, loanPayment } from "./loan-ahead"

/** A loan as it stands, with the payment that repeats. */
export interface LoanState {
  id: string
  /** With those that still hold until a day to come. */
  terms: Loan
  /** With the interest that was added up to `addedUpTo`. Below zero when too much was paid. */
  owed: Paise
  addedUpTo: DateKey
  payment: Paise
  /** The day its next open payment is due, also when that has passed. */
  nextPayment: DateKey
  /** What else is planned to it (above zero) and out of it after today, by its days. */
  others?: readonly LoanMove[]
}

/** Whether something is owed on a loan, or will be, as more is moved out of it than was overpaid. */
export const isOwed = ({ owed, others = [] }: Pick<LoanState, "owed" | "others">): boolean =>
  others.reduce((most, { change }) => most + Math.max(0, 0 - change), owed) > 0

export type Payoff = {
  /** Without a rate the interest is taken as zero, and the screen has to say so. */
  rateKnown: boolean
} & (
  | { ends: "on"; date: DateKey; months: number; interest: Paise }
  | { ends: "cleared" }
  /** What is owed does not go down. `smallest` is the least with which it does. */
  | { ends: "never"; smallest: Paise }
  /** Not within a hundred years. `goesDown` says whether less is owed by then, so it will end once. */
  | { ends: "too-late"; goesDown: boolean }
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
    ...{ interestFrom: Math.min(...months), wholeAfter: Math.max(...months), interest: 0 },
    /** How many of the others have happened, and the last day on which it was cleared. */
    ...{ happened: 0, goneOn: loan.addedUpTo },
    lastBorrowed: others.findLastIndex(({ change }) => change < 0),
  }
}
type LoanInMonths = ReturnType<typeof inMonths>

/** Whether anything is owed on it when a month begins, or will be. Once it is not, it never is. */
const isOpen = ({ owed, happened, lastBorrowed }: LoanInMonths) =>
  owed > 0 || happened <= lastBorrowed

function pay(loan: LoanInMonths, most: Paise, on: DateKey): Paise {
  const paid = loanPayment(-loan.owed, most)
  loan.owed -= paid
  if (paid > 0 && loan.owed === 0) loan.goneOn = on
  return paid
}

function charge(loan: LoanInMonths, interestOn: (owed: Paise) => Paise): void {
  const more = interestOn(Math.max(0, loan.owed))
  loan.owed += more
  loan.interest += more
}

const paymentDayIn = (month: number, { nextPayment, paidFrom, terms }: LoanInMonths): DateKey =>
  addMonths(nextPayment, month - paidFrom, terms.paymentDay)

/** On one day interest comes first. Then a loan grows, and is paid after that. */
const order = ["interest", "borrowed", "payment", "paid"] as const
interface Step {
  on: DateKey
  is: (typeof order)[number]
  happens: () => void
}
const inOrder = (a: Step, b: Step) =>
  a.on === b.on ? order.indexOf(a.is) - order.indexOf(b.is) : a.on < b.on ? -1 : 1

/** The interest of a month, and what else is planned for a loan in it. */
function stepsOf(loan: LoanInMonths, month: number, all: readonly LoanInMonths[]): Step[] {
  const steps = loan.charges
    .filter((one) => one.month === month)
    .map(({ from, day, terms }): Step => {
      const happens = () => {
        charge(loan, (owed) => interestBetween(from, day, owed, terms))
      }
      return { on: day, is: "interest", happens }
    })
  if (month > loan.wholeAfter) {
    const happens = () => {
      charge(loan, (owed) => monthInterest(owed, loan.terms))
    }
    steps.push({ on: paymentDayIn(month, loan), is: "interest", happens })
  }
  for (;;) {
    const move = loan.others[loan.happened]
    if (move === undefined || monthOf(move.on) > month) return steps
    loan.happened++
    const { on, change, between } = move
    const other = all.find(({ id }) => id === between)
    const happens = () => {
      if (change > 0) pay(loan, change, on)
      // One loan takes no more from another one than is owed on it.
      else loan.owed += other === undefined ? 0 - change : pay(other, 0 - change, on)
    }
    // From one loan to another it is one step, that of the loan that it leaves.
    if (change < 0 || other === undefined) {
      steps.push({ on, is: change < 0 ? "borrowed" : "paid", happens })
    }
  }
}

/** Whether nothing happens to a loan in a month but its payment, with the interest right before it. */
const isPlain = ({ wholeAfter, others, happened }: LoanInMonths, month: number) => {
  const next = others[happened]
  return month > wholeAfter && (next === undefined || monthOf(next.on) > month)
}

const byRate = (a: Pick<LoanState, "terms">, b: Pick<LoanState, "terms">) =>
  rateOf(b.terms) - rateOf(a.terms)

/**
 * The order in which loans get something extra: the highest rate first, then the one with less on
 * it, then as they stand in the lists. "Make this my plan" and "Move the payment" follow it. One on
 * which nothing is owed yet comes after all others.
 */
export const inPayoffOrder = <L extends Pick<LoanState, "terms" | "owed">>(
  loans: readonly L[],
): readonly L[] =>
  loans.toSorted(
    (a, b) => Number(b.owed > 0) - Number(a.owed > 0) || byRate(a, b) || a.owed - b.owed,
  )

const allRatesKnown = (loans: readonly LoanState[]) =>
  loans.every(({ terms }) => terms.rateBps !== null)

/**
 * When all loans are gone if the same sum is paid every month, that of their payments.
 * From the month after a loan was cleared, its payment goes to the next one, on the day of that one.
 * What is left over of a payment stays with the person.
 *
 * Next is the highest rate, then as they stand in the lists. What is owed does not count there: it
 * changes with each payment, and then the day would too, though nothing but that was paid.
 *
 * Only this sum moves it. A real payment stays where it is until somebody says otherwise. One on
 * which nothing is owed gives its payment from the month of its `nextPayment` on.
 */
export function payoffTogether(all: readonly LoanState[]): Exclude<Payoff, { ends: "never" }> {
  const open = all.toSorted(byRate).map(inMonths)
  const toClear = open.filter(isOwed)
  const rateKnown = allRatesKnown(toClear)
  if (toClear.length === 0) return { ends: "cleared", rateKnown }
  // Between two of these nothing is borrowed that was not owed before.
  const isNew = ({ change, between }: LoanMove) =>
    change < 0 && !open.some(({ id }) => id === between)
  // What is borrowed again for ever is never paid off, however often nothing is owed in between.
  if (open.some(({ others }) => others.some((one) => one.goesOn && isNew(one))))
    return { ends: "too-late", goesDown: true, rateKnown }
  const lastNew = new Map(open.map((loan) => [loan, loan.others.findLastIndex(isNew)]))

  const owing = toClear.filter(({ owed }) => owed > 0)
  const firstPayment = Math.min(...(owing[0] ? owing : toClear).map(({ paidFrom }) => paidFrom))
  const firstOthers = open.flatMap(({ others }) => others.slice(0, 1).map(({ on }) => monthOf(on)))
  const end = firstPayment + mostMonths
  const owedOnAll = () => open.reduce((sum, { owed }) => sum + owed, 0)
  let before = 0

  let month = Math.min(firstPayment, ...firstOthers, ...open.map((loan) => loan.interestFrom))
  for (; month < end; month++) {
    const paying = open.filter(({ paidFrom }) => paidFrom <= month)
    if (
      open.every((loan) => isPlain(loan, month)) &&
      paying.every((loan) => loan.owed > loan.payment)
    ) {
      for (const loan of open) charge(loan, (owed) => monthInterest(owed, loan.terms))
      for (const loan of paying) loan.owed -= loan.payment
    } else {
      payInMonth(month, open)
    }

    if (open.every((loan) => loan.owed <= 0 && loan.happened > (lastNew.get(loan) ?? -1))) {
      const date = open.map(({ goneOn }) => goneOn).reduce((last, on) => (on > last ? on : last))
      const months = Math.max(1, monthOf(date) - firstPayment + 1)
      const interest = open.reduce((sum, loan) => sum + loan.interest, 0)
      return { ends: "on", date, months, interest, rateKnown }
    }
    if (month === end - lastMonths) before = owedOnAll()
  }
  return { ends: "too-late", goesDown: owedOnAll() < before, rateKnown }
}

/** So many months at the end tell whether what is owed goes down. */
const lastMonths = 120

/** One month of all loans in the order of its days. The first in `open` is the next to be paid more. */
function payInMonth(month: number, open: readonly LoanInMonths[]): void {
  const handedOn = open
    .filter((loan) => loan.paidFrom <= month && !isOpen(loan))
    .reduce((sum, loan) => sum + loan.payment, 0)
  const isBorrowed = ({ others }: LoanInMonths) =>
    others.some(({ on, change }) => change < 0 && monthOf(on) === month)
  const next = open.find((loan) => loan.owed > 0 || (isOpen(loan) && isBorrowed(loan)))
  const steps = open.flatMap((loan) => {
    const on = paymentDayIn(month, loan)
    const payment: Step = {
      on,
      is: "payment",
      happens: () => {
        pay(loan, loan.payment + (loan === next ? handedOn : 0), on)
      },
    }
    return [...stepsOf(loan, month, open), ...(loan.paidFrom > month ? [] : [payment])]
  })
  for (const { happens } of steps.toSorted(inOrder)) happens()
}

/** When one loan ends at its own payment, with what else is planned for it. */
export function payoff(loan: LoanState): Payoff {
  const { owed, payment, others = [] } = loan
  const at = (tried: Paise) => payoffTogether([{ ...loan, payment: tried }])
  const endsOnce = (said: ReturnType<typeof at>) => said.ends !== "too-late" || said.goesDown
  const own = at(payment)
  if (endsOnce(own)) return own
  const all = others.reduce((sum, { change }) => sum + Math.abs(change), 2 * Math.max(0, owed))
  if (!endsOnce(at(all))) return own

  let [tooLittle, enough] = [payment, all]
  while (enough - tooLittle > 1) {
    const half = Math.floor((tooLittle + enough) / 2)
    if (endsOnce(at(half))) enough = half
    else tooLittle = half
  }
  return { ends: "never", smallest: enough, rateKnown: own.rateKnown }
}
