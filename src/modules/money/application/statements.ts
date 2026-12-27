import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import {
  assumedFor,
  balanceOf,
  cardBills,
  chargedLate,
  type EntrySaved,
  latestCheck,
  loweredFor,
  openBills,
  type StatementInput,
  type StoredCheck,
  workedOutBill,
} from "../domain"
import { cardsAfter, entryChange, statesAfter } from "./after"
import { stepsFor } from "./assumed-payments"
import { billChange, rowOfBill } from "./bill-changes"
import { reopenLeftOver } from "./close-account"
import { accountStates, entryOf } from "./listed"
import { billIn } from "./pay-bill"
import type { MoneyPorts, StoredLists } from "./ports"
import { newRow } from "./rows"

const isOpen = ({ accounts }: StoredLists, id: string) =>
  accounts.some((one) => one.id === id && one.closedAt === null)

/** Makes the bill of each card whose statement day has ended. A card that owes nothing gets none. */
export const makeStatements =
  ({ money, commit }: MoneyPorts): UseCase<unknown, { made: number }> =>
  async (_input, context) => {
    const { today } = context
    const stored = await money.lists(today)
    const made = cardsAfter(stored, [], today).flatMap(({ account, bills }) => {
      const last = bills.at(-1)
      if (last === undefined || last.amount <= 0 || !isOpen(stored, account.id)) return []
      const row = rowOfBill(stored, last)
      return row.version === 0 ? [billChange(row, row)] : []
    })
    await commit.commit(made, { label: "Card bills", undo: false }, context)
    return { made: made.length }
  }

/**
 * Takes the amount of the real statement. It is a check of the card at the end of that day too, so
 * what is owed moves with it, unless the card was checked later. The charges that are not on the
 * statement go on the next one and stay owed.
 */
export const makeConfirmStatement =
  ({ money, commit }: MoneyPorts): UseCase<StatementInput, EntrySaved> =>
  async ({ accountId, statementDate, amount, nextBill }, context) => {
    const { today, now } = context
    const stored = await money.lists(today)
    const cards = cardsAfter(stored, [], today).filter(({ account }) => isOpen(stored, account.id))
    const { card, bill } = billIn(cards, { cardId: accountId, statementDate })
    const { account } = card

    const late = new Set(
      chargedLate(stored.cardEntries.map(entryOf), accountId, statementDate).map(({ id }) => id),
    )
    if (nextBill.some((id) => !late.has(id))) {
      throw new AppError(
        "rule",
        "Only what was charged in the last days of the bill can go on the next one.",
      )
    }
    const entries = stored.cardEntries.map((row) =>
      late.has(row.id) ? { ...row, nextBill: nextBill.includes(row.id) } : row,
    )
    const moved = stored.cardEntries.flatMap((before, index) => {
      const after = entries[index]
      return after === undefined || after.nextBill === before.nextBill ? [] : [{ before, after }]
    })

    const row = rowOfBill(stored, bill)
    if (row.confirmed && row.amount === amount && moved.length === 0) {
      return {
        changeId: null,
        balances: [{ accountId, balance: card.balance }],
        reopened: [],
      }
    }

    // The same statement read again takes the place of the first look at it.
    const isThis = (check: StoredCheck) => check.ofStatement && check.date === statementDate
    const checks = stored.cardChecks.filter((check) => check.accountId === accountId)
    const before = checks.find(isThis)
    const others = checks.filter((check) => !isThis(check))
    const record = { account, statements: [], checks: others, entries: entries.map(entryOf) }
    const check: StoredCheck = {
      ...(before ?? newRow()),
      ...{ accountId, date: statementDate, checkedAt: now, ofStatement: true },
      amount: 0 - amount,
      gap: (workedOutBill(record, statementDate) ?? bill.amount) - amount,
    }

    const all = [...others, check]
    const own = stored.statements.filter((one) => one.accountId === accountId && one.id !== row.id)
    const statements = [...own, { ...row, amount, confirmed: true }]
    const read = { ...record, statements, checks: all }
    const billNow = cardBills(read, today).find((one) => one.statementDate === statementDate)
    // What was assumed for it is never more than what the statement says.
    const lowered =
      billNow === undefined ? [] : loweredFor(assumedFor(entries, bill), [bill, billNow])
    const less = stepsFor(entries, lowered)
    const byId = new Map(less.map((step) => [step.before?.id, step]))
    const paid = entries.flatMap(
      (entry) => byId.get(entry.id)?.after ?? (byId.has(entry.id) ? [] : entry),
    )
    const known = { ...read, entries: paid.map(entryOf) }
    const balance = balanceOf(account, latestCheck(all) ?? check, known.entries, today)
    const open = openBills(cardBills(known, today), -balance)
    // What is owed moves, so this can open another bill again as well.
    const bills = statements.flatMap((after) => {
      const isLeft = open.some((one) => one.statementDate === after.statementDate)
      const isGone = byId.get(after.transactionId ?? undefined)?.after === null
      const transactionId = isLeft || isGone ? null : after.transactionId
      const seen = after.id === row.id ? row : after
      return seen === row || transactionId !== seen.transactionId
        ? [billChange(seen, { ...after, transactionId })]
        : []
    })
    const payers = statesAfter(accountStates(stored, today), less, today)
      .filter((state) => less.some(({ before }) => before?.accountId === state.account.id))
      .map((state) => ({ accountId: state.account.id, balance: state.balance }))
    const balances = [{ accountId, balance }, ...payers]
    const leftOver = reopenLeftOver(stored, balances, today)
    const { changeId } = await commit.commit(
      [
        ...moved.map(entryChange),
        ...bills,
        // Nothing points to one that is taken away any more by then.
        ...less.map(entryChange),
        before === undefined
          ? { op: "insert", table: "balanceChecks", row: check }
          : { op: "update", table: "balanceChecks", before, after: check },
        ...leftOver.changes,
      ],
      { label: account.name, undo: true },
      context,
    )
    return { changeId, balances, reopened: leftOver.reopened }
  }
