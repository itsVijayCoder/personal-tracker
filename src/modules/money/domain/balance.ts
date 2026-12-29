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

/**
 * What an account holds at the end of a day, below zero for what is owed. It goes through the
 * entries and the interest once, so it has to be asked for its days in their order.
 */
export function balanceFrom(
  account: Account,
  check: BalanceCheck,
  entries: readonly Entry[],
): (day: DateKey) => Paise {
  invariant(check.accountId === account.id, "the check of another account")
  const loan = account.holder === "me" ? account.loan : null
  const waiting = entries
    .filter((entry) => countsAfter(check, entry))
    .toSorted((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .values()
  let entry = waiting.next().value
  let balance = check.amount
  let next = loan && { from: check.date, ...nextInterest(loan, check.date) }

  return (today) => {
    const addWhile = (isIn: (date: DateKey) => boolean) => {
      for (; entry !== undefined && isIn(entry.date); entry = waiting.next().value) {
        balance += changeOf(entry, account.id)
      }
    }
    while (loan !== null && next !== null && next.day <= today) {
      const { from, day, terms } = next
      addWhile((date) => date < day)
      balance -= interestBetween(from, day, Math.max(0, -balance), terms)
      next = { from: day, ...nextInterest(loan, day) }
    }
    addWhile((date) => date <= today)
    return balance
  }
}

/** The same for one day. */
export const balanceOf = (
  account: Account,
  check: BalanceCheck,
  entries: readonly Entry[],
  today: DateKey,
): Paise => balanceFrom(account, check, entries)(today)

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
