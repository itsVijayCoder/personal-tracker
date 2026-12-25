import { addDays, addMonths, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { CardAccount } from "./account"
import { type BalanceCheck, balanceOf, latestCheck } from "./balance"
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

/** A bill with the amount that holds today. */
export interface CardBill extends CardStatement {
  /** The transfers that reached the card since the statement day. */
  paid: Paise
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
const nextStatement = ({ card }: CardAccount, today: DateKey): DateKey =>
  nextOn(card.statementDay, addDays(today, -1))

/** Null when nothing says what was owed then, as for a card that is newer than the statement. */
function billedOn(
  { account, statements, checks, entries }: CardRecord,
  statementDate: DateKey,
): CardStatement | null {
  const stored = statements.find((statement) => statement.statementDate === statementDate) ?? null
  if (stored?.confirmed) return stored

  const check = latestCheck(checks.filter(({ date }) => date <= statementDate))
  if (check === null) return stored
  const onIt = entries.filter((entry) => !movedPast(statementDate, entry))
  return {
    accountId: account.id,
    dueDate: nextOn(account.card.dueDay, statementDate),
    confirmed: false,
    reopened: false,
    ...stored,
    statementDate,
    amount: -balanceOf(account, check, onIt, statementDate),
  }
}

/** The bills of one card whose statement day has ended, oldest first, paid or not. */
export function cardBills(record: CardRecord, today: DateKey): readonly CardBill[] {
  const { account, statements, entries } = record
  // Worked out even when the job that stores statements has not run yet.
  const last = addMonths(nextStatement(account, today), -1)
  const days = new Set([...statements.map(({ statementDate }) => statementDate), last])
  return [...days].sort().flatMap((day) => {
    const bill = billedOn(record, day)
    if (bill === null) return []
    const payments = entries.filter(
      ({ kind, date }) => kind === "move" && date > day && date <= today,
    )
    const paid = payments.reduce((sum, entry) => sum + Math.max(0, changeOf(entry, account.id)), 0)
    return [{ ...bill, paid }]
  })
}

/** What is left on one bill, never more than the card owes now. */
const leftToPay = ({ amount, paid }: CardBill, owed: Paise): Paise =>
  Math.max(0, Math.min(amount - paid, owed))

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
  const statementDate = nextStatement(account, today)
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
