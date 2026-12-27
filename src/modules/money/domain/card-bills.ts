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

/** A transfer that reached a card since the statement day of a bill. */
type BillPayment = Pick<Entry, "amount" | "date"> & { id: string }

/** A bill with the amount that holds today. */
export interface CardBill extends CardStatement {
  /** All but those that are known to be for something else. */
  payments: readonly BillPayment[]
  /** What came back to the card after the due day, before the app took the rest as paid. */
  refundedLate: Paise
  /** The check that the amount is worked out from. Null when the bill says it. */
  countedFrom: BalanceCheck | null
  /** The checks since the statement day, each with what can still be left of the bill after it. */
  checkedSince: readonly { check: BalanceCheck; left: Paise }[]
  /**
   * What the card held at the end of the due day, by its last check until then. Null while that day
   * is not over.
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
): Omit<CardBill, "payments" | "refundedLate" | "checkedSince" | "atDue"> | null {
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

/** Whether something that reached a card is for the bills after this one. */
const isForLater = (
  entry: Entry,
  { accountId, statementDate }: Pick<CardBill, "accountId" | "statementDate">,
): boolean =>
  entry.date > statementDate &&
  entry.paysAfter !== null &&
  entry.paysAfter >= statementDate &&
  changeOf(entry, accountId) > 0

/** What a refund from after the due day takes off a bill. One from before is in `atDue`. */
const refundedBy = (
  entry: Entry,
  bill: Pick<CardBill, "accountId" | "dueDate" | "statementDate">,
) =>
  entry.kind === "move" || entry.date <= bill.dueDate || isForLater(entry, bill)
    ? 0
    : Math.max(0, changeOf(entry, bill.accountId))

const sumOf = (payments: readonly Pick<BillPayment, "amount">[]): Paise =>
  payments.reduce((sum, { amount }) => sum + amount, 0)

/** What was paid of a bill, and beyond it. */
export const paidOf = ({ payments }: Pick<CardBill, "payments">): Paise => sumOf(payments)

/** The bills of one card whose statement day has ended, oldest first, paid or not. */
export function cardBills(record: CardRecord, today: DateKey): readonly CardBill[] {
  const { account, statements, checks, entries } = record
  // Worked out even when the job that stores statements has not run yet.
  const last = addMonths(nextStatement(account.card, today), -1)
  const days = new Set([...statements.map(({ statementDate }) => statementDate), last])
  return [...days].sort().flatMap((day) => {
    const bill = billedOn(record, day)
    if (bill === null) return []
    const own = entries.filter((entry) => entry.kind !== "move" || !isForLater(entry, bill))
    const since = own.filter(
      (entry) => entry.date > day && entry.date <= today && paidBy(entry, account.id) > 0,
    )
    const checkedSince = checks
      .filter(({ date }) => date > day)
      .map((check) => {
        const paid = sumOf(since.filter((entry) => countsAfter(check, entry)))
        return { check, left: 0 - check.amount - paid }
      })
    const { dueDate } = bill
    const check = latestCheck(checks.filter(({ date }) => date <= dueDate))
    const atDue =
      check !== null && dueDate < today
        ? { check, balance: balanceOf(account, check, own, dueDate) }
        : null
    const payments = since.map(({ id, amount, date }) => ({ id, amount, date }))
    const refundedLate = own
      .filter(({ date }) => date <= today)
      .reduce((sum, entry) => sum + refundedBy(entry, bill), 0)
    return [{ ...bill, payments, refundedLate, checkedSince, atDue }]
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
  if (entry.kind === "move" && isForLater(entry, before)) return before
  const wasThere = atDue !== null && entry.date <= dueDate && countsAfter(atDue.check, entry)
  const bill = wasThere
    ? { ...before, atDue: { ...atDue, balance: atDue.balance + change } }
    : before
  if (entry.date > statementDate) {
    const paid = paidBy(entry, accountId)
    if (paid === 0) {
      return { ...bill, refundedLate: bill.refundedLate + sign * refundedBy(entry, bill) }
    }
    const checkedSince = bill.checkedSince.map(({ check, left }) => {
      return { check, left: countsAfter(check, entry) ? left - paid * sign : left }
    })
    const { id, amount, date } = entry
    const others = bill.payments.filter((payment) => payment.id !== id)
    const payments = sign === 1 ? [...others, { id, amount, date }] : others
    return { ...bill, payments, checkedSince }
  }
  if (countedFrom === null || movedPast(statementDate, entry)) return bill
  return countsAfter(countedFrom, entry) ? { ...bill, amount: bill.amount - change } : bill
}

const isInTime = ({ date }: { date: DateKey }, { dueDate }: CardBill): boolean => date <= dueDate

const paidLate = (bill: CardBill): Paise =>
  sumOf(bill.payments.filter((payment) => !isInTime(payment, bill)))

/**
 * What was left of a bill at the end of its due day, never more than the card owed then, or at a
 * check before. Below zero when more was paid than that. While the day is not over, what is left by
 * now.
 */
function leftWhenDue(bill: CardBill): Paise {
  const late = paidLate(bill)
  const checks = bill.checkedSince
    .filter(({ check }) => isInTime(check, bill))
    .map(({ left }) => left + late)
  const owed = bill.atDue === null ? [] : [-bill.atDue.balance]
  return Math.min(bill.amount - (paidOf(bill) - late), ...owed, ...checks)
}

/**
 * What was paid of a bill beyond what there was to pay. Below zero while something is left. A refund
 * from after the due day takes something off it too, but not off one that waits for a person: what
 * was bought and brought back meanwhile was never on it.
 */
export const overpaidOn = (bill: CardBill): Paise =>
  paidLate(bill) + (bill.reopened ? 0 : bill.refundedLate) - leftWhenDue(bill)

/**
 * What is left on one bill, never more than the card owes now, or owed when it was due or at a
 * check since. A bill that was settled then stays so, and what is bought afterwards is on the next.
 */
const leftToPay = (bill: CardBill, owed: Paise): Paise =>
  Math.max(0, Math.min(-overpaidOn(bill), owed, ...bill.checkedSince.map(({ left }) => left)))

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
