import type { DateKey } from "@/shared/date"
import { invariant } from "@/shared/invariant"
import type { Paise } from "@/shared/money"
import type { Account } from "./account"
import { changeOf } from "./effect"
import type { Entry } from "./entry"
import { interestBetween, nextInterest } from "./interest"
import { movedPast } from "./next-bill"

/** The real figure of an account, as somebody read it. */
export interface BalanceCheck {
  accountId: string
  /** Signed: what is owed is below zero. */
  amount: Paise
  /** The day the figure is about. For a card's statement that is the statement day. */
  date: DateKey
  /** When it was entered, for a statement often days after its date. */
  checkedAt: number
  /** It came with a card's statement, so it leaves out what was moved to the next bill. */
  ofStatement: boolean
}

/** The one that counts: about the latest day, and of one day the one entered last. */
export function latestCheck<Check extends BalanceCheck>(checks: readonly Check[]): Check | null {
  return checks.reduce<Check | null>((latest, check) => {
    if (latest === null || check.date > latest.date) return check
    return check.date === latest.date && check.checkedAt > latest.checkedAt ? check : latest
  }, null)
}

/** Whether an entry changes this account since the check, or was in the checked figure already. */
export function countsAfter(check: BalanceCheck, entry: Entry): boolean {
  if (entry.date > check.date) return true
  const leavesHere = entry.accountId === check.accountId
  if (check.ofStatement && leavesHere && movedPast(check.date, entry)) return true
  const known = leavesHere ? entry.beforeCheck : entry.toBeforeCheck
  return entry.date === check.date && entry.enteredAt > check.checkedAt && !known
}

/**
 * Entries of one kind between the same accounts, added up. Those are in it that count for one of
 * the accounts since its last check, as only one side of a transfer may have been checked since.
 */
export interface EntrySum extends Pick<Entry, "kind" | "accountId" | "toAccountId" | "amount"> {
  countedFor: string
}

/**
 * What an account holds, from sums of what counts since its check. Not for a loan, whose interest
 * depends on the day of each payment: that takes `balanceOf`.
 */
export const withSums = (check: BalanceCheck, sums: readonly EntrySum[]): Paise =>
  sums.reduce(
    (balance, sum) =>
      sum.countedFor === check.accountId ? balance + changeOf(sum, check.accountId) : balance,
    check.amount,
  )

/** What an account holds at the end of a day, below zero for what is owed. */
export function balanceOf(
  account: Account,
  check: BalanceCheck,
  entries: readonly Entry[],
  today: DateKey,
): Paise {
  invariant(check.accountId === account.id, "the check of another account")
  const counted = entries.filter((entry) => entry.date <= today && countsAfter(check, entry))
  const sum = (some: readonly Entry[]) =>
    some.reduce((balance, entry) => balance + changeOf(entry, account.id), check.amount)
  const loan = account.holder === "me" ? account.loan : null
  if (loan === null) return sum(counted)

  let interest = 0
  let from = check.date
  let next = nextInterest(loan, from)
  while (next.day <= today) {
    const { day, terms } = next
    const before = sum(counted.filter(({ date }) => date < day)) - interest
    interest += interestBetween(from, day, Math.max(0, -before), terms)
    from = day
    next = nextInterest(loan, from)
  }
  return sum(counted) - interest
}

/**
 * How much of a payment a loan takes: never so much that more is paid than is owed on its day, or
 * on a day since, with the interest and the payments since. What was borrowed later is not paid
 * by it. An earlier day saves interest.
 */
export function loanTakes(
  { account, check, entries }: { account: Account; check: BalanceCheck; entries: readonly Entry[] },
  payment: Entry,
  today: DateKey,
): Paise {
  // The last check has it already.
  if (!countsAfter(check, payment)) return payment.amount
  // Only an entry can leave less owed than the day before.
  const since = entries.map(({ date }) => date).filter((on) => on > payment.date && on <= today)
  const days = [...new Set([payment.date, ...since])]
  const isTooMuch = (amount: Paise) => {
    const all = [...entries, { ...payment, amount }]
    return days.some((day) => balanceOf(account, check, all, day) > 0)
  }
  if (!isTooMuch(payment.amount)) return payment.amount
  let [most, tooMuch] = [0, payment.amount]
  while (tooMuch - most > 1) {
    const half = Math.floor((most + tooMuch) / 2)
    if (isTooMuch(half)) tooMuch = half
    else most = half
  }
  return most
}
