import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import {
  balanceOf,
  cardBills,
  chargedLate,
  type EntrySaved,
  latestCheck,
  openBills,
  type StatementInput,
  type StoredCheck,
  workedOutBill,
} from "../domain"
import { cardsAfter } from "./after"
import { billChange, rowOfBill } from "./bill-changes"
import { entryOf } from "./listed"
import { billIn } from "./pay-bill"
import type { MoneyPorts, StoredLists } from "./ports"
import { newRow } from "./rows"
import { entryChange } from "./save-entry"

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
    const balance = balanceOf(account, latestCheck(all) ?? check, record.entries, today)
    const open = openBills(cardBills({ ...record, statements, checks: all }, today), -balance)
    // What is owed moves, so this can open another bill again as well.
    const bills = statements.flatMap((after) => {
      const isLeft = open.some((one) => one.statementDate === after.statementDate)
      const transactionId = isLeft ? null : after.transactionId
      const known = after.id === row.id ? row : after
      return known === row || transactionId !== known.transactionId
        ? [billChange(known, { ...after, transactionId })]
        : []
    })
    const { changeId } = await commit.commit(
      [
        ...moved.map(entryChange),
        ...bills,
        before === undefined
          ? { op: "insert", table: "balanceChecks", row: check }
          : { op: "update", table: "balanceChecks", before, after: check },
      ],
      { label: account.name, undo: true },
      context,
    )
    return { changeId, balances: [{ accountId, balance }], reopened: [] }
  }
