import {
  behaviourOf,
  inPayoffOrder,
  interestAddedUpTo,
  type LoanState,
  type Payoff,
  payoff,
} from "@/modules/money/domain"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { isLoanPayment, type ItemState } from "./item"
import { plannedUntil } from "./movements"
import { changeAhead } from "./occurrences"
import { nextOpen } from "./open"
import type { MoneySnapshot } from "./snapshot"

/** What the rules of debt look at. The server has it without the rest of the snapshot. */
type Facts = Pick<MoneySnapshot, "accounts" | "items" | "today">

/** A loan that something is owed on. */
export interface OwedLoan {
  id: string
  name: string
  owed: Paise
  /** Without a rate its interest is taken as nothing, and that has to be said. */
  rateKnown: boolean
  /** As it stands once what is due by today is paid. Null when no payment is planned any more. */
  state: LoanState | null
  /** When it is gone at its own payment. Null when it has none. */
  alone: Payoff | null
  /** The account that pays it. */
  payerId: string | null
}

export interface Debt {
  /** Owed on all of them now. */
  left: Paise
  loans: readonly OwedLoan[]
  /** Those that nothing pays. No sum ahead can say when they are gone. */
  unplanned: readonly OwedLoan[]
  /** The others as `payoffTogether` takes them. */
  states: readonly LoanState[]
}

const goesOn = ({ item }: ItemState) => Number(item.endsOn === null)

/** The payments of a loan, the last one that began first. One that goes on is after one that ended. */
const paymentsOf = (items: Facts["items"], loanId: string): readonly ItemState[] =>
  items
    .filter(({ item }) => isLoanPayment(item) && item.toAccountId === loanId)
    .toSorted(
      (one, other) =>
        other.item.startsOn.localeCompare(one.item.startsOn) || goesOn(other) - goesOn(one),
    )

/** Everything that is owed on loans, with what is planned to pay it. */
export function debtOf(facts: Facts): Debt {
  const { accounts, items, today } = facts
  const byToday = plannedUntil(facts, today).filter(({ awaited }) => !awaited)
  const loans = accounts.flatMap(({ account, balance, check, closed }): OwedLoan[] => {
    if (account.holder !== "me" || closed || balance >= 0) return []
    if (!behaviourOf(account.behaviour).addsInterest) return []
    const { id, name, loan: terms } = account
    const payments = paymentsOf(items, id)
    const [last] = payments
    const nextPayment = last === undefined ? null : nextOpen(last, today)
    const about = {
      id,
      name,
      owed: 0 - balance,
      rateKnown: terms !== null && terms.rateBps !== null,
    }
    if (terms === null || last === undefined || nextPayment === null)
      return [{ ...about, ...{ state: null, alone: null, payerId: null } }]
    // What is due by today is paid at its own amount, whatever is changed now.
    const owed = byToday
      .filter(({ item }) => item.toAccountId === id)
      .reduce((left, { amount }) => left - amount, about.owed)
    const state: LoanState = {
      ...{ terms, owed, nextPayment, payment: last.item.amount },
      addedUpTo: interestAddedUpTo(terms, check.date, today),
    }
    return [{ ...about, state, alone: payoff(state), payerId: last.item.accountId }]
  })
  return {
    left: loans.reduce((sum, { owed }) => sum + owed, 0),
    loans,
    unplanned: loans.filter(({ state }) => state === null),
    states: loans.flatMap(({ state }) => (state === null ? [] : [state])),
  }
}

/**
 * What leaves next for a loan, by the days that Home shows: today's while it is open, and at the end
 * only what is still owed. Null when nothing does.
 */
export function nextPayment(
  facts: Facts,
  loanId: string,
): { date: DateKey; amount: Paise; payerId: string } | null {
  const { items, today } = facts
  // Months that are paid already can lie before it.
  const until = paymentsOf(items, loanId).reduce<DateKey>((last, payment) => {
    const next = nextOpen(payment, today)
    return next !== null && next > last ? next : last
  }, today)
  const next = plannedUntil(facts, until).find(
    ({ item, awaited }) => !awaited && isLoanPayment(item) && item.toAccountId === loanId,
  )
  return next === undefined
    ? null
    : { date: next.on, amount: next.amount, payerId: next.item.accountId }
}

/** A loan on which nothing is owed any more, and that is still paid each month. */
export interface ClearedLoan {
  id: string
  name: string
  amount: Paise
  payerId: string
  /** The next day on which it would be paid. */
  next: DateKey
}

/** Loans that are paid off with a payment that goes on. What it is for now, only a person can say. */
export const clearedLoans = ({ accounts, items, today }: Facts): readonly ClearedLoan[] =>
  accounts.flatMap(({ account, balance, closed }) => {
    if (account.holder !== "me" || closed || balance < 0) return []
    const [last] = paymentsOf(items, account.id)
    const next = last === undefined ? null : nextOpen(last, today)
    if (last === undefined || next === null) return []
    const { amount, accountId: payerId } = last.item
    return [{ id: account.id, name: account.name, amount, payerId, next }]
  })

/** What "Make this my plan" does. */
export interface LoanPlan {
  loan: OwedLoan
  /** Its payment now, and with what is extra. */
  was: Paise
  now: Paise
  /** The first day of the new amount. */
  from: DateKey
  payerId: string
}

/** The loan that anything extra goes to: the first in the order in which they are paid off. */
export function nextToPay({ loans }: Pick<Debt, "loans">): OwedLoan | null {
  const open = loans.flatMap((loan) =>
    loan.state === null || loan.state.owed === 0 ? [] : [{ loan, ...loan.state }],
  )
  return inPayoffOrder(open)[0]?.loan ?? null
}

/** Where something extra goes each month. Null when there is nothing, or nowhere for it to go. */
export function planFor(debt: Pick<Debt, "loans">, extra: Paise): LoanPlan | null {
  const loan = nextToPay(debt)
  if (loan === null || loan.state === null || loan.payerId === null || extra <= 0) return null
  const { payment: was, nextPayment: from } = loan.state
  return { ...{ loan, was, from }, now: was + extra, payerId: loan.payerId }
}

/** The snapshot once a loan is paid with another amount, from its next payment after today on. */
export function raised<S extends Facts>(
  snapshot: S,
  { loanId, amount }: { loanId: string; amount: Paise },
): S {
  const { items, today } = snapshot
  const [last] = paymentsOf(items, loanId)
  const next = last === undefined ? null : nextOpen(last, today)
  if (last === undefined || next === null) return snapshot
  const { ended, started } = changeAhead(last.item, next, `${last.item.id} raised`, { amount })
  return {
    ...snapshot,
    items: [
      ...items.map((one) => (one === last ? { ...one, item: ended } : one)),
      { item: started, settlements: [] },
    ],
  }
}
