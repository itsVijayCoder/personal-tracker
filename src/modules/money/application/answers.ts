import type { DateKey } from "@/shared/date"
import { AppError } from "@/shared/errors"
import {
  billAnswered,
  type BillInput,
  billOfDay,
  billOn,
  billsAsked,
  type CardFacts,
  endOfRow,
  type EntryInput,
  looksOf,
  placeOf,
  type StoredCheck,
  type StoredEntry,
  type StoredStatement,
  withChange,
} from "../domain"
import { cardsIn } from "./cards"
import type { OldBill, StoredLists, ToCard } from "./ports"
import { entryOf } from "./rows"

/** An entry with what was said of the bills of the card that it goes to. */
export interface Answered {
  after: StoredEntry
  /** The older bill, when it had not gone out by then after all. */
  reopens: readonly BillInput[]
}

interface Asked {
  /** The entries whose place it takes: itself before it was changed, or a guess. */
  before: readonly StoredEntry[]
  after: StoredEntry
  paysBill: EntryInput["paysBill"]
  oldBills: readonly OldBill[]
}

export const toCard = ({ kind, toAccountId, date }: EntryInput): ToCard =>
  kind === "move" ? { toAccountId, date } : null

/** What is read about the bills that a transfer may belong to. */
type Near = Pick<Asked, "oldBills"> & { stored: Pick<StoredLists, "cardChecks"> }

/** The bill in whose time a transfer reached its card, if it is one of these. */
export const oldBillOf = ({ stored, oldBills }: Near, row: StoredEntry): OldBill | undefined =>
  oldBills.find(({ statement }) => isInTimeOf(statement, stored.cardChecks)(row))

/** Whether a transfer reached its card in the time of a bill, however old that is. */
export function isInTimeOf(
  statement: StoredStatement,
  checks: readonly StoredCheck[],
): (row: StoredEntry) => boolean {
  const { accountId, statementDate } = statement
  const time = [{ statementDate, endsOn: endOfRow(statement) }]
  const own = checks.filter((check) => check.accountId === accountId)
  const looks = looksOf({ statements: [statement], checks: own })
  return (row) => {
    const { date } = placeOf(entryOf(row), { accountId, looks })
    return row.toAccountId === accountId && billOn(time, date) !== undefined
  }
}

/**
 * Refuses a transfer in the time of a bill before the last two, when the app took that one as paid.
 * Such a bill is not worked out any more, so its guess would stand beside the payment.
 */
function refuseOld(
  stored: StoredLists,
  facts: CardFacts,
  { before, after, oldBills }: Omit<Asked, "paysBill">,
): void {
  const card = stored.accounts.find(({ id }) => id === facts.accountId)
  const oldBill = oldBillOf({ stored, oldBills }, after)
  if (oldBill === undefined || card === undefined) return
  if (billOfDay(facts.bills, entryOf(after), facts) !== undefined) return
  const { statement, payment } = oldBill
  const isIn = isInTimeOf(statement, stored.cardChecks)
  const isKept = ({ toAccountId, date, toBeforeCheck }: StoredEntry) =>
    toAccountId === after.toAccountId &&
    date === after.date &&
    toBeforeCheck === after.toBeforeCheck
  // One that was there already stays there, and the guess itself may be changed.
  if (before.some((row) => row.id === payment.id || isKept(row) || isIn(row))) return
  throw new AppError(
    "rule",
    `The bill of ${card.name} from then was taken as paid. Change that payment instead.`,
  )
}

/**
 * Which bill a transfer to a card pays. Somebody has to say it when the app took a bill as paid that
 * it may be for.
 */
export function answered(stored: StoredLists, asked: Asked, today: DateKey): Answered {
  const { before, after, paysBill } = asked
  const card = stored.accounts.find(({ id }) => id === after.toAccountId)
  const all = cardsIn(stored, today).find(({ accountId }) => accountId === card?.id)
  if (after.kind !== "move" || card === undefined || all === undefined) {
    return { after: { ...after, notForBill: false }, reopens: [] }
  }
  const gone = before.map(entryOf)
  const facts = gone.reduce<CardFacts>(
    (known, row) => withChange(known, { before: row }, today),
    all,
  )
  refuseOld(stored, facts, asked)
  const answer = billAnswered(facts, { before: gone, after: entryOf(after) }, paysBill, today)
  if (answer === "unsaid") {
    throw new AppError("conflict", `This may be the bill of ${card.name}. Say whether it is.`)
  }
  if (answer === "elsewhere") {
    throw new AppError(
      "rule",
      "The bill counts what was paid up to its last day. Choose a later day.",
      { date: "Choose a later day." },
    )
  }
  const { notForBill, reopens } = answer
  return {
    after: { ...after, notForBill },
    reopens: reopens === null ? [] : [{ cardId: card.id, statementDate: reopens }],
  }
}

/**
 * Refuses a planned transfer that may be for a bill that was taken as paid, where nobody has said so.
 */
export function refuseTwice(
  stored: StoredLists,
  { after, oldBills }: Pick<Asked, "after" | "oldBills">,
  today: DateKey,
): void {
  const facts = cardsIn(stored, today).find(({ accountId }) => accountId === after.toAccountId)
  if (facts === undefined) return
  refuseOld(stored, facts, { before: [], after, oldBills })
  if (!isDoubtful(facts, after, today)) return
  const name = stored.accounts.find(({ id }) => id === facts.accountId)?.name ?? "the card"
  throw new AppError(
    "rule",
    `The bill of ${name} was taken as paid already. Say first that it has not gone out yet.`,
  )
}

/**
 * Whether only a person can say what a planned transfer to a card pays, as the bill of its day, or
 * the one before, was taken as paid. One that was due by the due day of its bill is the payment.
 */
export function isDoubtful(facts: CardFacts, row: StoredEntry, today: DateKey): boolean {
  const entry = entryOf(row)
  const own = billOfDay(facts.bills, entry, facts)
  return billsAsked(facts, entry, today).some(
    ({ bill, mustAnswer }) =>
      mustAnswer && !(bill.statementDate === own?.statementDate && row.date <= bill.dueDate),
  )
}
