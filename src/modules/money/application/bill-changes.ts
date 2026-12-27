import type { Change } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import type { BillInput, CardBill, StoredEntry, StoredStatement } from "../domain"
import { cardsAfter, type EntryStep } from "./after"
import type { MoneyRows, StoredLists } from "./ports"
import { newRow } from "./rows"

/** The row of a bill, or a new one when the job has not made it yet. */
export function rowOfBill(stored: StoredLists, bill: CardBill): StoredStatement {
  const { accountId, statementDate, dueDate, amount, confirmed, reopened } = bill
  const row = stored.statements.find(
    (one) => one.accountId === accountId && one.statementDate === statementDate,
  )
  return (
    row ?? {
      ...newRow(),
      ...{ accountId, statementDate, dueDate, amount, confirmed, reopened, transactionId: null },
    }
  )
}

export const billChange = (before: StoredStatement, after: StoredStatement): Change<MoneyRows> =>
  before.version === 0
    ? { op: "insert", table: "cardStatements", row: after }
    : { op: "update", table: "cardStatements", before, after }

const isPayment = (entry: StoredEntry | null, cardId: string): entry is StoredEntry =>
  entry?.kind === "move" && entry.toAccountId === cardId

/** Whether an entry goes on paying the bills that name it: only its words have changed. */
const paysAsBefore = ({ before, after }: EntryStep): boolean =>
  before !== null &&
  after?.kind === before.kind &&
  after.toAccountId === before.toAccountId &&
  after.amount === before.amount &&
  after.date === before.date

export interface BillsTouched {
  steps: readonly EntryStep[]
  /** Those of the steps that the app adds itself, as its assumed payments follow the rest. */
  byApp?: readonly EntryStep[]
  /** Every bill that says one of the entries before has paid it, however old. */
  paidBills: readonly StoredStatement[]
  /** One that somebody says is not paid yet. */
  reopened?: BillInput
}

/**
 * What a change of entries does to the bills of the cards they touch. A bill names the transfer
 * that paid it in full. When a person takes back or lowers a payment and more of a bill is open than
 * before, after its due day, it waits for that person, and time does not settle it any more.
 */
export function billChanges(
  stored: StoredLists,
  { steps, byApp = [], paidBills, reopened: notYet }: BillsTouched,
  today: DateKey,
): Change<MoneyRows>[] {
  const ids = steps
    .flatMap(({ before, after }) => [before, after])
    .flatMap((entry) => (entry === null ? [] : [entry.accountId, entry.toAccountId]))
    .concat(notYet?.cardId ?? [])
  const touched = new Set(
    stored.accounts.flatMap(({ id, statementDay }) =>
      statementDay !== null && ids.includes(id) ? [id] : [],
    ),
  )
  // Most entries have nothing to do with a card.
  if (touched.size === 0) return []

  const isByPerson = !steps.every(({ before, after }) => before === null && after?.assumed)
  const isPaidLess = (cardId: string) => {
    const paid = (entry: StoredEntry | null) => (isPayment(entry, cardId) ? entry.amount : 0)
    const more = steps
      .filter((step) => !byApp.includes(step))
      .reduce((sum, { before, after }) => sum + paid(after) - paid(before), 0)
    return more < 0
  }
  const leftBefore = new Map(
    cardsAfter(stored, [], today).map(({ account, bills }) => [
      account.id,
      new Map(bills.map(({ statementDate, left }) => [statementDate, left])),
    ]),
  )
  const looked = new Set<string>()

  const known = cardsAfter(stored, steps, today)
    .filter(({ account }) => touched.has(account.id))
    .flatMap(({ account: { id }, bills }) =>
      bills.flatMap((bill) => {
        const { statementDate, dueDate, left } = bill
        const row = rowOfBill(stored, bill)
        looked.add(row.id)
        const named = steps.some(({ before }) => before !== null && before.id === row.transactionId)
        const payer = steps.findLast(
          ({ after }) => isPayment(after, id) && after.date > statementDate,
        )?.after
        const was = leftBefore.get(id)?.get(statementDate) ?? 0
        const paidBy = named || was > 0 ? (payer?.id ?? null) : row.transactionId
        const transactionId = left > 0 ? null : paidBy

        const reopened =
          row.reopened ||
          (notYet?.cardId === id && notYet.statementDate === statementDate) ||
          (isByPerson && isPaidLess(id) && left > was && dueDate < today)
        return transactionId === row.transactionId && reopened === row.reopened
          ? []
          : [billChange(row, { ...row, transactionId, reopened })]
      }),
    )
  // What was left on an older one is on the bills since, so nothing else becomes of it.
  const older = paidBills
    .filter(({ id, transactionId }) => {
      const step = steps.find(({ before }) => before?.id === transactionId)
      return !looked.has(id) && step !== undefined && !paysAsBefore(step)
    })
    .map((row) => billChange(row, { ...row, transactionId: null }))
  return [...known, ...older]
}
