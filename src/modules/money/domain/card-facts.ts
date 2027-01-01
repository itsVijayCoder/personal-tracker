import { addDays, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { CardAccount } from "./account"
import { type BalanceCheck, countsAfter } from "./balance"
import { type BillDays, billDays, type CardStatement } from "./bill-days"
import { changeOf } from "./effect"
import type { Entry } from "./entry"
import { movedPast } from "./next-bill"

/** What happened on a card on one day, added up. */
export interface CardDay {
  date: DateKey
  /** How many looks at the card about that day it came after. */
  after: number
  /** What it did to the card, below zero for what was bought. */
  change: Paise
  /** What was moved to the card, for its bill and for something else. */
  paid: Paise
  paidElse: Paise
}
interface CardLook extends Pick<BalanceCheck, "date" | "checkedAt" | "ofStatement"> {
  owed: Paise
}
interface KnownBill extends BillDays {
  /** The moment at which its due day is over. What is assumed for it is made then. */
  overAt: number
}

/**
 * All that the bills of a card rest on, without what the app assumed for them itself. The server and
 * the browser work with the same.
 */
export interface CardFacts {
  accountId: string
  /** The last two whose statement day has ended, the older one first. */
  bills: readonly KnownBill[]
  /** The due days of older ones that the app took as paid. */
  tookBefore: readonly DateKey[]
  /** By their days, and those of one day in the order in which they were made. */
  looks: readonly CardLook[]
  days: readonly CardDay[]
}

/** One card with all that is known of it. The checks go back to before the older bill. */
export interface CardRecord {
  account: Pick<CardAccount, "id" | "card">
  statements: readonly CardStatement[]
  checks: readonly BalanceCheck[]
  entries: readonly Entry[]
}

const inOrder = (a: CardLook, b: CardLook) =>
  a.date === b.date ? a.checkedAt - b.checkedAt : a.date < b.date ? -1 : 1

/** The real statements are looks at the card too, also the one that a card was added with. */
export function looksOf({
  statements,
  checks,
}: Pick<CardRecord, "statements" | "checks">): readonly CardLook[] {
  const looks = checks.map(({ amount, date, checkedAt, ofStatement }) => ({
    ...{ owed: 0 - amount, date, checkedAt, ofStatement },
  }))
  const missing = statements
    .filter(({ confirmed }) => confirmed)
    .filter(({ statementDate }) => {
      return !looks.some(({ ofStatement, date }) => ofStatement && date === statementDate)
    })
    .map(({ amount: owed, statementDate: date }) => {
      // It was said together with the first figure of the card.
      const checkedAt = Math.min(...looks.map((look) => look.checkedAt))
      return { owed, date, checkedAt, ofStatement: true }
    })
  return [...looks, ...missing].toSorted(inOrder)
}

/**
 * The day that an entry has on a card, for everything that is said of its bills. A charge that a
 * statement left for the next one, and what was typed after a statement about its own day, have the
 * day after it.
 */
export function placeOf(
  entry: Entry,
  { accountId, looks }: Pick<CardFacts, "accountId" | "looks">,
): Pick<CardDay, "date" | "after"> {
  const isCharge = entry.accountId === accountId
  const left = looks.find((look) => look.ofStatement && isCharge && movedPast(look.date, entry))
  if (left !== undefined) return { date: addDays(left.date, 1), after: 0 }
  const seen = looks.filter(
    ({ date, checkedAt }) =>
      date === entry.date &&
      countsAfter({ accountId, amount: 0, date, checkedAt, ofStatement: false }, entry),
  )
  return seen.some(({ ofStatement }) => ofStatement)
    ? { date: addDays(entry.date, 1), after: 0 }
    : { date: entry.date, after: seen.length }
}

const isAssumedFor = ({ assumed, kind, toAccountId, itemId }: Entry, cardId: string): boolean =>
  assumed && kind === "move" && toAccountId === cardId && itemId === null

/** What the app assumed for one of these bills. It follows the facts and is none of them. */
export const isGuess = (
  entry: Entry,
  { accountId, bills }: Pick<CardFacts, "accountId" | "bills">,
): boolean => isAssumedFor(entry, accountId) && bills.some(({ dueDate }) => dueDate === entry.date)

const isSameTime = (one: Pick<CardDay, "date" | "after">, other: typeof one) =>
  one.date === other.date && one.after === other.after

/** The day of an entry with it, or without it when the sign is turned round. */
function withEntryOn(day: CardDay, entry: Entry, accountId: string, sign: 1 | -1): CardDay {
  const isPaid = entry.kind === "move" && entry.toAccountId === accountId
  const amount = isPaid ? sign * entry.amount : 0
  return {
    ...day,
    change: day.change + sign * changeOf(entry, accountId),
    paid: day.paid + (entry.notForBill ? 0 : amount),
    paidElse: day.paidElse + (entry.notForBill ? amount : 0),
  }
}

const nothing = { change: 0, paid: 0, paidElse: 0 }

function withOne(facts: CardFacts, entry: Entry, sign: 1 | -1, today: DateKey): CardFacts {
  const { accountId } = facts
  const isHere = entry.accountId === accountId || entry.toAccountId === accountId
  if (!isHere || entry.date > today || isGuess(entry, facts)) return facts
  return withDay(facts, placeOf(entry, facts), (day) => withEntryOn(day, entry, accountId, sign))
}

/** Changes the one record that a card has of a time. */
function withDay(
  facts: CardFacts,
  place: Pick<CardDay, "date" | "after">,
  change: (day: CardDay) => CardDay,
): CardFacts {
  const others = facts.days.filter((day) => !isSameTime(day, place))
  const day = facts.days.find((one) => isSameTime(one, place)) ?? { ...place, ...nothing }
  return { ...facts, days: [...others, change(day)] }
}

/** The facts as they were before something was bought today. */
export function withoutSpending(facts: CardFacts, spent: Paise, date: DateKey): CardFacts {
  if (spent === 0) return facts
  const after = facts.looks.filter((look) => look.date === date).length
  return withDay(facts, { date, after }, (day) => ({ ...day, change: day.change + spent }))
}

/** The bill in whose time a day is. */
export const billOn = <Bill extends Pick<BillDays, "statementDate" | "endsOn">>(
  bills: readonly Bill[],
  day: DateKey,
): Bill | undefined => bills.find((bill) => day > bill.statementDate && day <= bill.endsOn)

/** Whether an entry pays a bill of a card, or says at least that it does. */
const isForBill = (entry: Entry, facts: CardFacts, { dueDate }: BillDays): boolean =>
  entry.kind === "move" &&
  entry.toAccountId === facts.accountId &&
  !entry.notForBill &&
  billOn(facts.bills, placeOf(entry, facts).date)?.dueDate === dueDate

/** The facts once somebody has said of a bill: "It has not gone out yet". */
export const reopened = (facts: CardFacts, statementDate: DateKey): CardFacts => ({
  ...facts,
  bills: facts.bills.map((bill) =>
    bill.statementDate === statementDate ? { ...bill, reopened: true } : bill,
  ),
})

export interface FactChange {
  before?: Entry | undefined
  after?: Entry | undefined
}

/**
 * The bill that a change of its assumed payment says has not gone out yet: the payment is deleted,
 * or does not pay that bill any more.
 */
export function letGoBy(facts: CardFacts, { before, after }: FactChange): BillDays | undefined {
  if (before === undefined || !isGuess(before, facts)) return undefined
  const bill = facts.bills.find(({ dueDate }) => dueDate === before.date)
  const stays = bill !== undefined && after !== undefined && isForBill(after, facts, bill)
  return stays ? undefined : bill
}

/** The facts once an entry is added, changed or deleted. */
export function withChange(facts: CardFacts, change: FactChange, today: DateKey): CardFacts {
  const { before, after } = change
  const without = before === undefined ? facts : withOne(facts, before, -1, today)
  const now = after === undefined ? without : withOne(without, after, 1, today)
  const bill = letGoBy(facts, change)
  return bill === undefined ? now : reopened(now, bill.statementDate)
}

/** The facts of a card from everything that is stored of it. `overAt` says when a day is over. */
export function cardFacts(
  record: CardRecord,
  today: DateKey,
  overAt: (day: DateKey) => number,
): CardFacts {
  const { account, statements, entries } = record
  const bills = billDays(account, statements, today).map((bill) => ({
    ...bill,
    overAt: overAt(bill.dueDate),
  }))
  const known = { accountId: account.id, bills, looks: looksOf(record) }
  const oldest = bills[0]?.statementDate ?? today
  const facts = {
    ...known,
    tookBefore: entries
      .filter((entry) => isAssumedFor(entry, account.id) && entry.date <= oldest)
      .map(({ date }) => date),
  }
  const days = new Map<string, CardDay>()
  for (const entry of entries) {
    if (entry.date > today || isGuess(entry, facts)) continue
    const place = placeOf(entry, facts)
    const key = `${place.date} ${String(place.after)}`
    const day = days.get(key) ?? { ...place, ...nothing }
    days.set(key, withEntryOn(day, entry, account.id, 1))
  }
  return { ...facts, days: [...days.values()] }
}
