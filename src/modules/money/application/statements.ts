import type { Change } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import { invariant } from "@/shared/invariant"
import type { UseCase } from "@/shared/use-case"
import {
  type BillInput,
  cardBills,
  changeOf,
  chargedLate,
  type EntrySaved,
  type LateCharge,
  lineOf,
  placeOf,
  type StatementInput,
  type StoredCheck,
} from "../domain"
import { entryChange } from "./after"
import { cardsIn, rowOfBill } from "./cards"
import { billIn } from "./pay-bill"
import { type OldBillReader, replacedBy } from "./old-bills"
import { toLists } from "./listed"
import type { MoneyPorts, MoneyRows, StoredLists } from "./ports"
import { entryOf, newRow } from "./rows"
import { nothingStored, storeMoney } from "./store"

const isOpen = ({ accounts }: StoredLists, id: string) =>
  accounts.some((one) => one.id === id && one.closedAt === null)

/** What the entries say of a bill, as if nobody had seen its statement. */
function workedOut(stored: StoredLists, asked: BillInput, today: BillInput["statementDate"]) {
  const { cardId, statementDate } = asked
  const isThis = ({ accountId }: { accountId: string }, date: string) =>
    accountId === cardId && date === statementDate
  const cards = cardsIn(
    {
      ...stored,
      statements: stored.statements.map((row) =>
        isThis(row, row.statementDate) ? { ...row, confirmed: false } : row,
      ),
      cardChecks: stored.cardChecks.filter((one) => !(one.ofStatement && isThis(one, one.date))),
    },
    today,
  )
  const facts = cards.find(({ accountId }) => accountId === cardId)
  const bills = facts ? cardBills(facts, today) : []
  return bills.find((bill) => bill.statementDate === statementDate)?.amount
}

/**
 * Stores the last bills of each card, so that their days are known when they are not among the last
 * any more. Two, as a run can have been missed. A card that owes nothing gets none.
 */
export const makeStatements =
  ({ money, commit }: MoneyPorts): UseCase<unknown, { made: number }> =>
  async (_input, context) => {
    const { today } = context
    const stored = await money.lists(today)
    const made = cardsIn(stored, today)
      .filter(({ accountId }) => isOpen(stored, accountId))
      .flatMap((facts) => cardBills(facts, today))
      .filter(({ amount }) => amount > 0)
      .flatMap(({ accountId: cardId, statementDate }) => {
        const row = rowOfBill(stored, { cardId, statementDate }, today)
        return row?.version === 0 ? [{ op: "insert", table: "cardStatements", row } as const] : []
      })
    await commit.commit(made, { label: "Card bills", undo: false }, context)
    return { made: made.length }
  }

/** The latest first. The amount is what the charge added to what is owed. */
export const makeGetLateCharges =
  ({ money }: Pick<MoneyPorts, "money">): UseCase<BillInput, { charges: readonly LateCharge[] }> =>
  async ({ cardId, statementDate }, { today }) => {
    const stored = await money.lists(today)
    const names = toLists(stored, today)
    const charges = chargedLate(stored.cardEntries.map(entryOf), cardId, statementDate)
    return {
      charges: charges
        .map((entry) => ({
          ...{ id: entry.id, date: entry.date, title: lineOf(entry, names).title },
          amount: 0 - changeOf(entry, cardId),
        }))
        .toSorted((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
    }
  }

/**
 * Takes the amount of the real statement. It is a check of the card at the end of that day too, so
 * what is owed moves with it, unless the card was checked later. The charges that are not on the
 * statement go on the next one and stay owed.
 */
export const makeConfirmStatement =
  ({
    money,
    commit,
  }: Pick<MoneyPorts, "commit"> & { money: OldBillReader }): UseCase<StatementInput, EntrySaved> =>
  async ({ accountId, statementDate, amount, nextBill, onlyFirst }, context) => {
    const { today, now } = context
    const stored = await money.lists(today)
    const cards = cardsIn(stored, today).filter((facts) => isOpen(stored, facts.accountId))
    const asked = { cardId: accountId, statementDate }
    const bill = billIn(cards, asked, today)
    const facts = cards.find((one) => one.accountId === accountId)

    const charges = chargedLate(stored.cardEntries.map(entryOf), accountId, statementDate)
    const late = new Set(charges.map(({ id }) => id))
    if (nextBill.some((id) => !late.has(id))) {
      throw new AppError(
        "rule",
        "Only what was charged in the last days of the bill can go on the next one.",
      )
    }
    const moved = stored.cardEntries.flatMap((before) => {
      const after = { ...before, nextBill: nextBill.includes(before.id) }
      return late.has(before.id) && after.nextBill !== before.nextBill ? [{ before, after }] : []
    })

    const row = rowOfBill(stored, asked, today)
    invariant(row !== undefined, "a bill that was there a moment ago")
    const known = nothingStored(stored, [accountId], today)
    // The same statement read again takes the place of the first look at it.
    const before = stored.cardChecks.find(
      (one) => one.accountId === accountId && one.ofStatement && one.date === statementDate,
    )
    if (onlyFirst && before !== undefined) {
      if (row.amount === amount && moved.length === 0) return known
      throw new AppError(
        "conflict",
        "This bill was compared with its statement already. Nothing was changed.",
      )
    }
    // What was typed for its day since the last look was not on it then, and is now.
    const isSeenAnew = stored.cardEntries
      .map(entryOf)
      .some(
        (entry) =>
          entry.date === statementDate &&
          [entry.accountId, entry.toAccountId].includes(accountId) &&
          !nextBill.includes(entry.id) &&
          facts !== undefined &&
          placeOf(entry, facts).date !== statementDate,
      )
    const isSame = row.confirmed && row.amount === amount && moved.length === 0
    if (isSame && !isSeenAnew) return known

    const onNext = charges
      .filter(({ id }) => nextBill.includes(id))
      .reduce((sum, charge) => sum - changeOf(charge, accountId), 0)
    const check: StoredCheck = {
      ...(before ?? newRow()),
      ...{ accountId, date: statementDate, checkedAt: now, ofStatement: true },
      amount: 0 - amount,
      gap: (workedOut(stored, asked, today) ?? bill.amount) - onNext - amount,
    }
    const after = { ...row, amount, confirmed: true }
    const changes: Change<MoneyRows>[] = [
      ...moved.map(entryChange),
      row.version === 0
        ? { op: "insert", table: "cardStatements", row: after }
        : { op: "update", table: "cardStatements", before: row, after },
      before === undefined
        ? { op: "insert", table: "balanceChecks", row: check }
        : { op: "update", table: "balanceChecks", before, after: check },
    ]
    return storeMoney(
      { commit },
      stored,
      {
        changes: [...changes, ...(await replacedBy(money, stored, changes, today))],
        label: stored.accounts.find(({ id }) => id === accountId)?.name ?? "Card bill",
      },
      context,
    )
  }
