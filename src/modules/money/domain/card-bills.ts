import { addDays, addMonths, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { CardAccount, CardTerms } from "./account"
import { type BalanceCheck, balanceOf, countsAfter, latestCheck } from "./balance"
import { changeOf } from "./effect"
import type { Entry } from "./entry"
import { nextOn } from "./month-day"
import { movedPast } from "./next-bill"

/** A bill as it is stored. */
export interface CardStatement {
  accountId: string
  statementDate: DateKey
  dueDate: DateKey
  /** What was owed at the end of the statement day, below zero for a card in credit. */
  amount: Paise
  /** Compared with the real statement. Until then the entries say what the amount is. */
  confirmed: boolean
  /** Somebody said that it has not been paid yet, so time does not settle it. */
  reopened: boolean
}

/**
 * How many bills of a card are looked at: the last one, and the one before it, whose payment may
 * have been assumed. What is left on an older one is on these as well.
 */
export const lastBills = 2

/** The last bills of one card, and older ones that somebody said are not paid. */
export function knownBills<Bill extends CardStatement & { transactionId: string | null }>(
  all: readonly Bill[],
): readonly Bill[] {
  const byDay = all.toSorted((a, b) => (a.statementDate < b.statementDate ? 1 : -1))
  return byDay.filter(
    ({ reopened, transactionId }, index) =>
      index < lastBills || (reopened && transactionId === null),
  )
}

/** A bill with the amount that holds today. */
export interface CardBill extends CardStatement {
  /** The transfers that reached the card since the statement day. */
  paid: Paise
  /** Of these, the ones after the due day. */
  paidLate: Paise
  /** The check that the amount is worked out from. Null when the bill says it. */
  countedFrom: BalanceCheck | null
  /** The checks since the statement day, each with what can still be left of the bill after it. */
  checkedSince: readonly { check: BalanceCheck; left: Paise }[]
  /**
   * What the card held at the end of the due day, by its last check. Null while that day is not
   * over, and once the card was checked after it.
   */
  atDue: { check: BalanceCheck; balance: Paise } | null
}
export interface OpenBill extends CardBill {
  left: Paise
}

/** One card with all that is known of it. The checks go back to before its last statement. */
export interface CardRecord {
  account: CardAccount
  statements: readonly CardStatement[]
  checks: readonly BalanceCheck[]
  entries: readonly Entry[]
}

/** The statement day that ends next. Today, if it is one. */
const nextStatement = (
  { statementDay }: Pick<CardTerms, "statementDay">,
  today: DateKey,
): DateKey => nextOn(statementDay, addDays(today, -1))

/** Null when nothing says what was owed then, as for a card that is newer than the statement. */
function billedOn(
  { account, statements, checks, entries }: CardRecord,
  statementDate: DateKey,
): Omit<CardBill, "paid" | "paidLate" | "checkedSince" | "atDue"> | null {
  const stored = statements.find((statement) => statement.statementDate === statementDate) ?? null
  const asStored = stored && { ...stored, countedFrom: null }
  if (stored?.confirmed) return asStored

  const check = latestCheck(checks.filter(({ date }) => date <= statementDate))
  if (check === null) return asStored
  const onIt = entries.filter((entry) => !movedPast(statementDate, entry))
  return {
    accountId: account.id,
    dueDate: nextOn(account.card.dueDay, statementDate),
    confirmed: false,
    reopened: false,
    ...stored,
    statementDate,
    amount: 0 - balanceOf(account, check, onIt, statementDate),
    countedFrom: check,
  }
}

/** What a bill comes to by the entries alone, whatever its statement says. Null when unknown. */
export const workedOutBill = (record: CardRecord, statementDate: DateKey): Paise | null =>
  billedOn({ ...record, statements: [] }, statementDate)?.amount ?? null

/**
 * The bill that was out already when a card was added. Somebody has just said that it is not paid,
 * so one that is overdue is not taken as paid either.
 */
export function billAtStart(
  days: Pick<CardTerms, "statementDay" | "dueDay">,
  billed: Paise,
  today: DateKey,
): Omit<CardStatement, "accountId"> {
  const statementDate = addMonths(nextStatement(days, today), -1)
  const dueDate = nextOn(days.dueDay, statementDate)
  return {
    statementDate,
    dueDate,
    amount: billed,
    confirmed: true,
    reopened: dueDate < today,
  }
}

/** What an entry pays of a card's bills: only transfers do, not refunds. */
const paidBy = (entry: Entry, cardId: string): Paise =>
  entry.kind === "move" ? Math.max(0, changeOf(entry, cardId)) : 0

/** The bills of one card whose statement day has ended, oldest first, paid or not. */
export function cardBills(record: CardRecord, today: DateKey): readonly CardBill[] {
  const { account, statements, checks, entries } = record
  // Worked out even when the job that stores statements has not run yet.
  const last = addMonths(nextStatement(account.card, today), -1)
  const check = latestCheck(checks)
  const days = new Set([...statements.map(({ statementDate }) => statementDate), last])
  return [...days].sort().flatMap((day) => {
    const bill = billedOn(record, day)
    if (bill === null) return []
    const since = entries.filter(({ date }) => date > day && date <= today)
    const paidIn = (some: readonly Entry[]) =>
      some.reduce((sum, entry) => sum + paidBy(entry, account.id), 0)
    const checkedSince = checks
      .filter(({ date }) => date > day)
      .map((check) => {
        const paid = paidIn(since.filter((entry) => countsAfter(check, entry)))
        return { check, left: 0 - check.amount - paid }
      })
    const isOver = check !== null && bill.dueDate < today && check.date <= bill.dueDate
    const atDue = isOver
      ? { check, balance: balanceOf(account, check, entries, bill.dueDate) }
      : null
    const paidLate = paidIn(since.filter(({ date }) => date > bill.dueDate))
    return [{ ...bill, paid: paidIn(since), paidLate, checkedSince, atDue }]
  })
}

/**
 * A bill after an entry was added, or taken away again with the sign turned round. Only a bill
 * that nobody confirmed still follows the entries up to its statement day.
 */
export function withEntryOnBill(
  before: CardBill,
  entry: Entry,
  sign: 1 | -1,
  today: DateKey,
): CardBill {
  const { accountId, statementDate, dueDate, countedFrom, atDue } = before
  const change = sign * changeOf(entry, accountId)
  if (change === 0 || entry.date > today) return before
  const wasThere = atDue !== null && entry.date <= dueDate && countsAfter(atDue.check, entry)
  const bill = wasThere
    ? { ...before, atDue: { ...atDue, balance: atDue.balance + change } }
    : before
  if (entry.date > statementDate) {
    const paid = paidBy(entry, accountId) * sign
    const checkedSince = bill.checkedSince.map(({ check, left }) => {
      return { check, left: countsAfter(check, entry) ? left - paid : left }
    })
    const paidLate = bill.paidLate + (entry.date > dueDate ? paid : 0)
    return { ...bill, paid: bill.paid + paid, paidLate, checkedSince }
  }
  if (countedFrom === null || movedPast(statementDate, entry)) return bill
  return countsAfter(countedFrom, entry) ? { ...bill, amount: bill.amount - change } : bill
}

/**
 * What was left of a bill at the end of its due day, never more than the card owed then. Below zero
 * when more was paid than that. While the day is not over, what is left by now.
 */
export const leftWhenDue = ({ amount, paid, paidLate, atDue }: CardBill): Paise =>
  Math.min(amount - (paid - paidLate), atDue === null ? Infinity : -atDue.balance)

/**
 * What is left on one bill, never more than the card owes now, or owed when it was due or at a
 * check since. A bill that was settled then stays so, and what is bought afterwards is on the next.
 */
const leftToPay = (bill: CardBill, owed: Paise): Paise => {
  const checks = bill.checkedSince.map(({ left }) => left)
  return Math.max(0, Math.min(leftWhenDue(bill) - bill.paidLate, owed, ...checks))
}

/**
 * The bills of one card that are not settled, oldest first. `owed` is what the card owes now.
 *
 * A statement holds what was left on the one before, so each bill counts only what is new on it.
 */
export function openBills(bills: readonly CardBill[], owed: Paise): readonly OpenBill[] {
  let older = 0
  return bills.flatMap((bill) => {
    const left = Math.max(0, leftToPay(bill, owed) - older)
    older += left
    return left > 0 ? [{ ...bill, left }] : []
  })
}

export interface NextBill {
  statementDate: DateKey
  dueDate: DateKey
  amount: Paise
}

/** The bill that is still growing: what the card owes beyond its open bills. */
export function nextBill(
  account: CardAccount,
  open: readonly OpenBill[],
  owed: Paise,
  today: DateKey,
): NextBill {
  const statementDate = nextStatement(account.card, today)
  const billed = open.reduce((sum, { left }) => sum + left, 0)
  return {
    statementDate,
    dueDate: nextOn(account.card.dueDay, statementDate),
    amount: Math.max(0, owed - billed),
  }
}

/** Shops often send a charge a day or two late. */
const daysLate = 5

/** The charges to ask about when the real statement is lower than the app's: "On this bill?" */
export const chargedLate = (
  entries: readonly Entry[],
  cardId: string,
  statementDate: DateKey,
): readonly Entry[] =>
  entries.filter(
    (entry) =>
      entry.date >= addDays(statementDate, -daysLate) &&
      entry.date <= statementDate &&
      changeOf(entry, cardId) < 0,
  )
