import type { DateKey } from "@/shared/date"
import { AppError } from "@/shared/errors"
import {
  billAnswered,
  type BillInput,
  billOfDay,
  billOn,
  billsAsked,
  cardBills,
  type CardFacts,
  endOf,
  type EntryInput,
  type StoredEntry,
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
  oldBill: OldBill | null
}

export const toCard = ({ kind, toAccountId, date }: EntryInput): ToCard =>
  kind === "move" ? { toAccountId, date } : null

/**
 * Refuses a transfer in the time of a bill before the last two, when the app took that one as paid.
 * Such a bill is not worked out any more, so its guess would stand beside the payment.
 */
function refuseOld(
  stored: StoredLists,
  facts: CardFacts,
  { before, after, oldBill }: Omit<Asked, "paysBill">,
): void {
  const card = stored.accounts.find(({ id }) => id === facts.accountId)
  if (oldBill === null || card === undefined || card.statementDay === null) return
  if (billOfDay(facts.bills, entryOf(after), facts) !== undefined) return
  const { statement, payment } = oldBill
  const { statementDate, dueDate, endsOn } = statement
  const days = { statementDate, dueDate }
  const time = [
    { statementDate, endsOn: endsOn ?? endOf({ statementDay: card.statementDay }, days) },
  ]
  const isIn = ({ toAccountId, date }: StoredEntry) =>
    toAccountId === card.id && billOn(time, date) !== undefined
  // One that was there already stays there, and the guess itself may be changed.
  if (!isIn(after) || before.some((row) => row.id === payment.id || isIn(row))) return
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
 * Refuses a planned transfer that would stand beside the guess for its bill. One that was due by the
 * due day is the payment, and takes the place of the guess.
 */
export function refuseTwice(
  stored: StoredLists,
  { after, oldBill }: Pick<Asked, "after" | "oldBill">,
  today: DateKey,
): void {
  const facts = cardsIn(stored, today).find(({ accountId }) => accountId === after.toAccountId)
  if (facts === undefined) return
  refuseOld(stored, facts, { before: [], after, oldBill })
  const entry = entryOf(after)
  const own = billOfDay(cardBills(facts, today), entry, facts)
  if (own === undefined || own.taken === 0 || after.date <= own.dueDate) return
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
