import { addMonths, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Loan } from "./account"
import { interestBetween, monthInterest, nextInterest, rateOf } from "./interest"

/** What a payment really takes: never more than is owed. `balance` is signed. */
export const loanPayment = (balance: Paise, payment: Paise): Paise =>
  Math.min(Math.max(0, -balance), payment)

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

/** What one entry does to a loan, on its day. */
export interface LoanMove {
  on: DateKey
  change: Paise
  /** The loan on the other side, where money goes from one to another. */
  between?: string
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
    ...{ interestFrom: Math.min(...months), wholeAfter: Math.max(...months), interest: 0 },
    /** How many of the others have happened, and the last day on which it was cleared. */
    ...{ happened: 0, goneOn: loan.addedUpTo },
    lastBorrowed: others.findLastIndex(({ change }) => change < 0),
    /** What was still owed right after its payment of a month. */
    left: 0,
    /** Whether something was owed on it yet. */
    hasBegun: loan.owed > 0,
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
      if (change > 0) pay(loan, change, () => on)
      // One loan takes no more from another one than is owed on it.
      else loan.owed += other === undefined ? 0 - change : pay(other, 0 - change, () => on)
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
 * What is left over goes on in `inPayoffOrder`, so a cleared loan's payment moves on, and that of one
 * on which nothing is owed yet does not. What is extra begins with the next payment of the first of
 * them, as "Make this my plan" makes it a part of that.
 *
 * Only this sum moves it. A real payment stays where it is until somebody says otherwise.
 */
export const payoffTogether = (all: readonly LoanState[], extra: Paise): Payoff =>
  followed(all, extra).payoff

/** So many months at the end tell whether what is owed goes down. */
const lastMonths = 120

function followed(all: readonly LoanState[], extra: Paise): { payoff: Payoff; goesDown: boolean } {
  const open = inPayoffOrder(all.filter(isOwed)).map(inMonths)
  const rateKnown = allRatesKnown(open)
  const [first] = open
  if (first === undefined) return { payoff: { ends: "cleared", rateKnown }, goesDown: true }

  const owing = open.filter(({ owed }) => owed > 0)
  const firstPayment = Math.min(...(owing[0] ? owing : open).map(({ paidFrom }) => paidFrom))
  const firstOthers = open.flatMap(({ others }) => others.slice(0, 1).map(({ on }) => monthOf(on)))
  const end = firstPayment + mostMonths
  const owedOnAll = () => open.reduce((sum, { owed }) => sum + owed, 0)
  let before = 0

  let month = Math.min(firstPayment, ...firstOthers, ...open.map((loan) => loan.interestFrom))
  for (; month < end; month++) {
    let toPay = 0
    const payMonthly = (loan: LoanInMonths) => {
      if (loan.paidFrom > month) return
      loan.hasBegun ||= loan.owed > 0
      if (!loan.hasBegun) return
      const most = loan === first ? loan.payment + extra : loan.payment
      toPay += most - pay(loan, most, () => paymentDayIn(month, loan))
      loan.left = loan.owed
    }
    if (open.every((loan) => isPlain(loan, month))) {
      for (const loan of open) {
        charge(loan, (owed) => monthInterest(owed, loan.terms))
        payMonthly(loan)
      }
    } else {
      const steps = open.flatMap((loan) => {
        const on = paymentDayIn(month, loan)
        const payment = {
          on,
          is: "payment",
          happens: () => {
            payMonthly(loan)
          },
        } as const
        return [...stepsOf(loan, month, open), payment]
      })
      for (const { happens } of steps.toSorted(inOrder)) happens()
    }
    // What is over goes on, but not to what was borrowed after the payments of the month.
    for (const loan of open) {
      if (loan.paidFrom > month || !loan.hasBegun) continue
      toPay -= pay(loan, Math.min(toPay, loan.left), () => paymentDayIn(month, loan))
    }

    if (!open.some(isOpen)) {
      const date = open.map(({ goneOn }) => goneOn).reduce((last, on) => (on > last ? on : last))
      const months = Math.max(1, monthOf(date) - firstPayment + 1)
      const interest = open.reduce((sum, loan) => sum + loan.interest, 0)
      return { payoff: { ends: "on", date, months, interest, rateKnown }, goesDown: true }
    }
    if (month === end - lastMonths) before = owedOnAll()
  }
  return { payoff: { ends: "too-late", rateKnown }, goesDown: owedOnAll() < before }
}

/** When one loan ends at its own payment, with what else is planned for it. */
export function payoff(loan: LoanState): Payoff {
  const { owed, payment, others = [] } = loan
  const at = (tried: Paise) => followed([{ ...loan, payment: tried }], 0)
  const own = at(payment)
  const never = own.payoff.ends === "too-late" && !own.goesDown
  const all = others.reduce((sum, { change }) => sum + Math.abs(change), 2 * Math.max(0, owed))
  // Where more is borrowed for ever, no payment clears it.
  if (!never || at(all).payoff.ends !== "on") return own.payoff

  let [tooLittle, enough] = [payment, all]
  while (enough - tooLittle > 1) {
    const half = Math.floor((tooLittle + enough) / 2)
    if (at(half).payoff.ends === "on") enough = half
    else tooLittle = half
  }
  return { ends: "never", smallest: enough, rateKnown: own.payoff.rateKnown }
}
