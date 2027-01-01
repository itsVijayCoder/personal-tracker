import {
  type Account,
  behaviourOf,
  changeOf,
  inPayoffOrder,
  interestAddedUpTo,
  isOwed,
  type LoanMove,
  type LoanState,
  mostMonths,
  type OwnAccount,
  type Payoff,
  payoff,
  payoffTogether,
} from "@/modules/money/domain"
import { addDays, addMonths, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { isLoanPayment, type ItemState, paymentsOf } from "./item"
import { owedAfterToday, plannedUntil, sidesIn } from "./movements"
import { changeAhead } from "./occurrences"
import { isFromPerson, nextOpen, openOccurrences } from "./open"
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
  readonly alone: Payoff | null
  /** The account that pays it. */
  payerId: string | null
}

export interface Debt {
  /** Owed on all of them now. */
  left: Paise
  loans: readonly OwedLoan[]
  /** Those that nothing pays. No sum ahead can say when they are gone. */
  unplanned: readonly OwedLoan[]
  /** The others as `payoffTogether` takes them, and the cleared ones whose payment goes on. */
  states: readonly LoanState[]
}

const isLoan = (account: Account): account is OwnAccount =>
  account.holder === "me" && behaviourOf(account.behaviour).addsInterest

/** The next day on which a payment can have another amount. That is after all that is settled. */
const nextNew = (payment: ItemState, after: DateKey): DateKey | null => {
  const settled = payment.settlements.filter(({ result }) => result !== "reopened")
  return nextOpen(
    payment,
    settled.reduce((last, { date }) => (date > last ? date : last), after),
  )
}

/**
 * What else will happen to each loan after today, besides its payment from a day on: a planned
 * transfer to it or out of it. What a person is to pay is not counted before it is there.
 */
function othersIn({ accounts, items, today }: Facts, until: DateKey) {
  const sides = sidesIn({ accounts })
  return (loanId: string, payment: ItemState | undefined, from: DateKey | null): LoanMove[] =>
    items
      .filter(({ item }) => [item.accountId, item.toAccountId].includes(loanId))
      .filter((one) => one !== payment || from !== null)
      .filter(({ item }) => !isFromPerson(item, sides))
      .flatMap((state) => {
        const { entryKind: kind, accountId, toAccountId, amount, rule, endsOn } = state.item
        const isOwn = state === payment && from !== null
        const dates = openOccurrences(state, today, isOwn ? addDays(from, -1) : until)
        const last = !isOwn && rule.repeats !== "once" && endsOn === null ? dates.at(-1) : undefined
        return dates
          .filter(({ due }) => due > today)
          .map((date) => ({
            on: date.on,
            change: changeOf({ kind, accountId, toAccountId, amount }, loanId),
            ...(date === last && { goesOn: true }),
          }))
      })
      .sort((a, b) => (a.on === b.on ? a.change - b.change : a.on < b.on ? -1 : 1))
}

/** Everything that is owed on loans, or will be, with what is planned to pay it. */
export function debtOf(facts: Facts): Debt {
  const { accounts, items, today } = facts
  const afterToday = owedAfterToday(facts)
  // Followed for so long from the first payment, which is up to ten years ahead.
  const othersFor = othersIn(facts, addMonths(today, mostMonths + 121))
  const states: LoanState[] = []
  const loans = accounts.flatMap(({ account, balance, check, closed }): OwedLoan[] => {
    if (!isLoan(account) || closed) return []
    const { id, name, loan: terms } = account
    const payments = paymentsOf(items, id)
    const [last] = payments
    const nextPayment = last === undefined ? null : nextNew(last, today)
    // What is due by today is paid at its own amount, whatever is changed now.
    const owed = afterToday.get(id) ?? 0 - balance
    const others = othersFor(id, last, nextPayment)
    const isLeft = isOwed({ owed, others })
    const isListed = isLeft || balance < 0
    const about = {
      ...{ id, name, owed: Math.max(0, 0 - balance) },
      rateKnown: terms !== null && terms.rateBps !== null,
    }
    if (terms === null || last === undefined || nextPayment === null)
      return isListed ? [{ ...about, ...{ state: null, alone: null, payerId: null } }] : []
    const [since = nextPayment] = payments.flatMap((one) => nextOpen(one, today) ?? []).toSorted()
    const state: LoanState = {
      ...{ id, terms, owed, others, nextPayment, since, payment: last.item.amount },
      addedUpTo: interestAddedUpTo(terms, check.date, today),
    }
    const from = isLeft ? nextPayment : nextNew(last, addMonths(today, 0, 31))
    if (from !== null) states.push({ ...state, nextPayment: from })
    if (!isListed) return []
    const { accountId: payerId } = last.item
    return [
      {
        ...{ ...about, state, payerId },
        // Followed for up to a hundred years, so only where somebody looks at it.
        get alone() {
          return payoff(state)
        },
      },
    ]
  })
  return {
    left: loans.reduce((sum, { owed }) => sum + owed, 0),
    loans,
    unplanned: loans.filter(({ state }) => state === null),
    states,
  }
}

/**
 * What leaves next for a loan, by the days that Home shows: today's while it is open, and at the end
 * only what is still owed. One within the next year is always found. Null means that there is
 * none by then: where a loan is cleared before its payment each month, a later one is not looked for.
 */
export function nextPayment(
  facts: Facts,
  loanId: string,
): { date: DateKey; amount: Paise; payerId: string } | null {
  const { items, today } = facts
  // Something else may clear it before, and what it gives later is paid back after that. What it
  // gives again and again may be cleared each time, so that is followed for that year.
  const gives = items
    .filter(({ item }) => item.accountId === loanId)
    .flatMap((one) => nextOpen(one, today) ?? [])
  const days = [today, ...gives, ...gives.map((day) => addMonths(day, 12))]
  // Months that are paid already can lie before it.
  const until = paymentsOf(items, loanId)
    .flatMap((payment) => days.flatMap((day) => nextOpen(payment, day) ?? []))
    .reduce<DateKey>((last, next) => (next > last ? next : last), today)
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
export function clearedLoans(facts: Facts): readonly ClearedLoan[] {
  const { accounts, items, today } = facts
  // One that will be borrowed from again still needs its payment.
  const owed = new Set(debtOf(facts).loans.map(({ id }) => id))
  // So does one that gives something by today, which the payment of today may just cover.
  const gives = new Set(
    plannedUntil(facts, today).flatMap(({ item: { entryKind, accountId } }) =>
      entryKind === "in" ? [] : [accountId],
    ),
  )
  return accounts.flatMap(({ account, balance, closed }) => {
    if (account.holder !== "me" || closed || balance < 0) return []
    if (owed.has(account.id) || gives.has(account.id)) return []
    const [last] = paymentsOf(items, account.id)
    const next = last === undefined ? null : nextOpen(last, today)
    if (last === undefined || next === null) return []
    const { amount, accountId: payerId } = last.item
    return [{ id: account.id, name: account.name, amount, payerId, next }]
  })
}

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
    loan.state !== null && isOwed(loan.state) ? [{ loan, ...loan.state }] : [],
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

/** When all loans are gone with something extra each month, once "Make this my plan" has stored it. */
export function payoffWith(facts: Facts, extra: Paise): ReturnType<typeof payoffTogether> {
  const plan = planFor(debtOf(facts), extra)
  const then = plan === null ? facts : raised(facts, { loanId: plan.loan.id, amount: plan.now })
  return payoffTogether(debtOf(then).states)
}

/** The snapshot once a loan is paid with another amount, from its next payment after today on. */
export function raised<S extends Facts>(
  snapshot: S,
  { loanId, amount }: { loanId: string; amount: Paise },
): S {
  const { items, today } = snapshot
  const [last] = paymentsOf(items, loanId)
  const from = last === undefined ? null : nextNew(last, today)
  if (last === undefined || from === null) return snapshot
  const { ended, started } = changeAhead(last.item, from, `${last.item.id} raised`, { amount })
  return {
    ...snapshot,
    items: [
      ...items.map((one) => (one === last ? { ...one, item: ended } : one)),
      { item: started, settlements: [] },
    ],
  }
}
