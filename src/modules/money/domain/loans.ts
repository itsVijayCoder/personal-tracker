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
  /** What is owed does not go down. `smallest` is the least that would clear it. */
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
    /** The last month whose payment was made, and what was owed right after it and still is. */
    ...{ paidIn: 0, left: 0 },
    /** Whether something was owed on it yet. */
    hasBegun: loan.owed > 0,
  }
}
type LoanInMonths = ReturnType<typeof inMonths>

/** Whether anything is still owed on it, or will be, in the middle of the sum. */
const isOpen = ({ owed, happened, lastBorrowed }: LoanInMonths) =>
  owed > 0 || happened <= lastBorrowed

function pay(loan: LoanInMonths, most: Paise, on: DateKey): Paise {
  const paid = loanPayment(-loan.owed, most)
  loan.owed -= paid
  loan.left = Math.min(loan.left, Math.max(0, loan.owed))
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
      loan.hasBegun ||= loan.owed > 0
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

/**
 * The order in which loans get what is left over: the highest rate first, then the one with less on
 * it, then as they stand in the lists. "Make this my plan" and a cleared loan's payment follow it.
 * One on which nothing is owed yet comes after all others.
 */
export const inPayoffOrder = <L extends Pick<LoanState, "terms" | "owed">>(
  loans: readonly L[],
): readonly L[] =>
  loans.toSorted(
    (a, b) =>
      Number(b.owed > 0) - Number(a.owed > 0) ||
      rateOf(b.terms) - rateOf(a.terms) ||
      a.owed - b.owed,
  )

const allRatesKnown = (loans: readonly LoanState[]) =>
  loans.every(({ terms }) => terms.rateBps !== null)

/**
 * When all loans are gone if the same sum is paid every month: their payments and something extra.
 * A cleared loan's payment goes to the next one in `inPayoffOrder`, on the day of that one, as when
 * somebody moves it there. What is left over of a payment goes on from its own day. The payment of a
 * loan on which nothing is owed yet stays. What is extra begins with the next payment of the first of
 * them, as "Make this my plan" makes it a part of that.
 *
 * Only this sum moves it. A real payment stays where it is until somebody says otherwise.
 */
export function payoffTogether(
  all: readonly LoanState[],
  extra: Paise,
): Exclude<Payoff, { ends: "never" }> {
  const open = inPayoffOrder(all.filter(isOwed)).map(inMonths)
  const rateKnown = allRatesKnown(open)
  const [first] = open
  if (first === undefined) return { ends: "cleared", rateKnown }
  // Between two of these nothing is borrowed that was not owed before.
  const isNew = ({ change, between }: LoanMove) =>
    change < 0 && !open.some(({ id }) => id === between)
  // What is borrowed again for ever is never paid off, however often nothing is owed in between.
  if (open.some(({ others }) => others.some((one) => one.goesOn && isNew(one))))
    return { ends: "too-late", goesDown: true, rateKnown }
  const lastNew = new Map(open.map((loan) => [loan, loan.others.findLastIndex(isNew)]))

  const owing = open.filter(({ owed }) => owed > 0)
  const firstPayment = Math.min(...(owing[0] ? owing : open).map(({ paidFrom }) => paidFrom))
  const firstOthers = open.flatMap(({ others }) => others.slice(0, 1).map(({ on }) => monthOf(on)))
  const end = firstPayment + mostMonths
  const mostOf = (loan: LoanInMonths) => (loan === first ? loan.payment + extra : loan.payment)
  const owedOnAll = () => open.reduce((sum, { owed }) => sum + owed, 0)
  let before = 0

  let month = Math.min(firstPayment, ...firstOthers, ...open.map((loan) => loan.interestFrom))
  for (; month < end; month++) {
    const paying = open.filter(({ paidFrom }) => paidFrom <= month)
    if (
      open.every((loan) => isPlain(loan, month)) &&
      paying.every((loan) => loan.owed > mostOf(loan))
    ) {
      for (const loan of open) charge(loan, (owed) => monthInterest(owed, loan.terms))
      for (const loan of paying) loan.owed -= mostOf(loan)
    } else {
      payInMonth(month, open, mostOf)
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

/** One month of all loans in the order of its days. `open` is in the order in which they are paid off. */
function payInMonth(
  month: number,
  open: readonly LoanInMonths[],
  mostOf: (loan: LoanInMonths) => Paise,
): void {
  const paying = open.filter(({ paidFrom }) => paidFrom <= month)
  const gone = paying.filter((loan) => loan.hasBegun && !isOpen(loan))
  let over = gone.reduce((sum, loan) => sum + mostOf(loan), 0)
  const payOn = (loan: LoanInMonths, on: DateKey) => {
    loan.paidIn = month
    if (loan.hasBegun && !gone.includes(loan)) over += mostOf(loan) - pay(loan, mostOf(loan), on)
    loan.left = Math.max(0, loan.owed)
    for (const next of paying) {
      // It waits for the day of a loan that comes before the others.
      if (next.owed > 0 && next.paidIn < month) return
      // Nor does it go to what was borrowed after the payment of the month.
      over -= pay(next, Math.min(over, next.left), on)
    }
    over = 0
  }
  const steps = open.flatMap((loan) => {
    const on = paymentDayIn(month, loan)
    const payment: Step = {
      on,
      is: "payment",
      happens: () => {
        payOn(loan, on)
      },
    }
    return [...stepsOf(loan, month, open), ...(loan.paidFrom > month ? [] : [payment])]
  })
  for (const { happens } of steps.toSorted(inOrder)) happens()
}

/** When one loan ends at its own payment, with what else is planned for it. */
export function payoff(loan: LoanState): Payoff {
  const { owed, payment, others = [] } = loan
  const at = (tried: Paise) => payoffTogether([{ ...loan, payment: tried }], 0)
  const own = at(payment)
  if (own.ends !== "too-late" || own.goesDown) return own
  const all = others.reduce((sum, { change }) => sum + Math.abs(change), 2 * Math.max(0, owed))
  if (at(all).ends !== "on") return own

  let [tooLittle, enough] = [payment, all]
  while (enough - tooLittle > 1) {
    const half = Math.floor((tooLittle + enough) / 2)
    if (at(half).ends === "on") enough = half
    else tooLittle = half
  }
  return { ends: "never", smallest: enough, rateKnown: own.rateKnown }
}
