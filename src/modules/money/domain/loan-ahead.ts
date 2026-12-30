import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Loan } from "./account"
import type { BalanceCheck } from "./balance"
import { interestBetween, nextInterest } from "./interest"

/** What a payment really takes: never more than is owed. `balance` is signed. */
export const loanPayment = (balance: Paise, payment: Paise): Paise =>
  Math.min(Math.max(0, -balance), payment)

/** What one entry does to a loan, on its day. */
export interface LoanMove {
  on: DateKey
  change: Paise
  /** The loan on the other side, where money goes from one to another. */
  between?: string
  /** It is the last one that is known of something that repeats for ever. */
  goesOn?: boolean
}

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
  const take = (on: DateKey, change: Paise): Paise => {
    const { balance, from } = grownTo(loan, now, on)
    const taken = change < 0 ? change : loanPayment(balance, change)
    now = { balance: balance + taken, from }
    return taken
  }
  /** What it holds on a day that is not before the last change. */
  const holds = (on: DateKey): Paise => grownTo(loan, now, on).balance
  return Object.assign(take, { holds })
}

const byDay = (a: LoanMove, b: LoanMove) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0)

/** What a loan holds on a day, with the interest and everything that moved after its check. */
export function loanHolds(
  loan: Loan,
  check: Pick<BalanceCheck, "amount" | "date">,
  { moves, today }: { moves: readonly LoanMove[]; today: DateKey },
): Paise {
  const last = moves.toSorted(byDay).reduce<Standing>(
    (now, { on, change }) => {
      const { balance, from } = grownTo(loan, now, on)
      return { balance: balance + change, from }
    },
    { balance: check.amount, from: check.date },
  )
  return grownTo(loan, last, today).balance
}

/**
 * How much of a payment a loan takes: never so much that more is paid than is owed at the end of its
 * day, or of a day since, with the interest and with everything that moved after its check. What was
 * paid since came in its place, and what was borrowed later is not paid by it. An earlier day saves
 * interest.
 */
export function mostTaken(
  loan: Loan,
  check: Pick<BalanceCheck, "amount" | "date">,
  { moves, payment }: { moves: readonly LoanMove[]; payment: LoanMove },
): Paise {
  const all = [...moves, { ...payment, change: 0 }].toSorted(byDay)
  const own = all.findIndex(({ on, change }) => on === payment.on && change === 0)
  const isTooMuch = (amount: Paise): boolean => {
    let now: Standing = { balance: check.amount, from: check.date }
    return all.some(({ on, change }, index) => {
      const { balance, from } = grownTo(loan, now, on)
      now = { balance: balance + (index === own ? amount : change), from }
      // Only what moves can leave less owed than the day before.
      return on >= payment.on && all[index + 1]?.on !== on && now.balance > 0
    })
  }
  if (!isTooMuch(payment.change)) return payment.change
  let [most, tooMuch] = [0, payment.change]
  while (tooMuch - most > 1) {
    const half = Math.floor((most + tooMuch) / 2)
    if (isTooMuch(half)) tooMuch = half
    else most = half
  }
  return most
}
