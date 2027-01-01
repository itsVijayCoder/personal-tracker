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
  /** It is the last one that is known of something that repeats for ever. */
  goesOn?: boolean
}

/** What a loan holds, signed, and up to which day its interest is in it. */
export interface Standing {
  balance: Paise
  from: DateKey
}

/** The same with the interest that is added up to a day, on which something changes or not. */
export function grownTo(loan: Loan, now: Standing, on: DateKey, isChange = false): Standing {
  const { day, terms } = nextInterest(loan, now.from, isChange ? on : undefined)
  if (day > on) return now
  const interest = interestBetween(now.from, day, Math.max(0, -now.balance), terms)
  return grownTo(loan, { balance: now.balance - interest, from: day }, on, isChange)
}

/** The same once something has moved. A payment that took nothing is no change. */
export function movedOn(loan: Loan, now: Standing, { on, change }: LoanMove): Standing {
  const { balance, from } = grownTo(loan, now, on, change !== 0)
  return { balance: balance + change, from }
}

/**
 * Follows a loan through what is planned for it. Each call is one change, in the order of the
 * days, and gives what it really takes: a payment is never more than is owed on its day.
 */
export function followLoan(loan: Loan, start: Standing) {
  let now = start
  const take = (on: DateKey, change: Paise): Paise => {
    const { balance } = grownTo(loan, now, on, true)
    const taken = change < 0 ? change : loanPayment(balance, change)
    now = movedOn(loan, now, { on, change: taken })
    return taken
  }
  /** How it stands on a day that is not before the last change. */
  const standsOn = (on: DateKey): Standing => grownTo(loan, now, on)
  return Object.assign(take, { standsOn })
}

const byDay = (a: LoanMove, b: LoanMove) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0)

/** How a loan stands on a day, with the interest and everything that moved after its check. */
export function loanStands(
  loan: Loan,
  check: Pick<BalanceCheck, "amount" | "date">,
  { moves, today }: { moves: readonly LoanMove[]; today: DateKey },
): Standing {
  const start: Standing = { balance: check.amount, from: check.date }
  const last = moves.toSorted(byDay).reduce((now, move) => movedOn(loan, now, move), start)
  return grownTo(loan, last, today)
}

/** What it holds then. */
export const loanHolds = (...of: Parameters<typeof loanStands>): Paise => loanStands(...of).balance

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
      now = movedOn(loan, now, { on, change: index === own ? amount : change })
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
