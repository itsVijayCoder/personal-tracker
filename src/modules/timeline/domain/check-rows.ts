import { addDays, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import {
  type BalanceCheck,
  billOfDay,
  cardBills,
  type CardFacts,
  changeOf,
  countsAfter,
  type Entry,
  isDoubtful,
  isLeftOpen,
  isGuess,
  loanTakes,
  openBill,
} from "@/modules/money/domain"
import { assumedPayments } from "./assumed"
import { entryFor } from "./item-entry"
import { openOccurrences } from "./open"
import { type MoneySnapshot, waitKey } from "./snapshot"
import { withEntry, withReopened } from "./with-entry"

/** How far around today something planned is asked about, in days. */
const daysAround = 5

/** Something planned that moves money of an account, and that its real figure may not agree with. */
export interface CheckRow {
  /** Of the item and its day, or of the card and the day of its bill. */
  key: string
  of: "date" | "bill"
  /** The item, or the card. */
  id: string
  name: string
  due: DateKey
  amount: Paise
  /** What it does to the account that is checked. */
  change: Paise
  /** The account on its other side, whose balance an answer changes as well. */
  otherId: string | null
  /** What the app believes: whether it has happened. */
  happened: boolean
  /** The figure speaks against what the app believes, so nobody but a person can say. */
  mustAnswer: boolean
  /** The other account, when it was looked at on the day that the payment will have. */
  asksAbout: { id: string; name: string } | null
}

/** A row with what only the rules need to know of it. */
export interface PlannedRow extends CheckRow {
  /** The payment as it is stored once somebody says that it has happened, or the assumed one. */
  entry: Entry
  /** The day of the bill. Null for a date of an item. */
  statementDate: DateKey | null
  /** Left out unless it has to be answered. */
  isFar: boolean
}

const stateOf = ({ accounts }: MoneySnapshot, id: string | null) =>
  accounts.find(({ account }) => account.id === id)

/**
 * What an entry really is, as a loan takes no more than is owed on it. The one that it stands
 * `instead` of is not among what the loan has then.
 */
export function cappedBy(
  { accounts, today }: Pick<MoneySnapshot, "accounts" | "today">,
  entry: Entry,
  instead?: Entry | null,
): Entry {
  const to = accounts.find(({ account }) => account.id === entry.toAccountId)
  if (to?.account.holder !== "me" || to.account.loan === null) return entry
  const entries = to.entries.filter(({ id }) => id !== instead?.id)
  return { ...entry, amount: loanTakes({ ...to, entries }, entry, today) }
}

/**
 * Whether the server wants another answer before it takes a transfer to a card, or cannot tell the
 * bill that it pays.
 */
function waitsForMore(entry: Entry, { cards, today }: MoneySnapshot): boolean {
  const facts = cards.find(({ accountId }) => accountId === entry.toAccountId)
  if (facts === undefined) return false
  return billOfDay(facts.bills, entry, facts) === undefined || isDoubtful(facts, entry, today)
}

/** A date of an item that time has settled, with the entry that the next run of the job stores. */
export interface PassedDate {
  itemId: string
  due: DateKey
  entry: Entry
  /** The job stores no entry and opens the date, as only a person can say which bill it pays. */
  waits: boolean
}

/**
 * What time has settled before today and the job has not stored yet, and the facts with it. Of all of
 * it, or of the oldest `most`.
 */
export function timePassed(
  snapshot: MoneySnapshot,
  now: number,
  most = Number.POSITIVE_INFINITY,
): { facts: MoneySnapshot; passed: readonly PassedDate[] } {
  const passed: PassedDate[] = []
  let facts = snapshot
  while (passed.length < most) {
    // Each rests on all that is settled before it. A loan may have grown by then, or not after all.
    const [next] = assumedPayments(facts)
    if (next === undefined) break
    const { item, due, amount } = next
    const id = waitKey(item.id, due)
    const entry = entryFor(item, { id, amount, date: due, now, assumed: true })
    const waits = facts.cards.some((card) => isLeftOpen(card, entry, facts.today))
    facts = waits
      ? withReopened(facts, { itemId: item.id, date: due })
      : withEntry(facts, { after: entry, due })
    passed.push({ itemId: item.id, due, entry, waits })
  }
  return { facts, passed }
}

/** The facts that a check of a balance rests on, or it would not ask about a bill of yesterday. */
export const withTimePassed = (
  snapshot: MoneySnapshot,
  now: number,
  most?: number,
): MoneySnapshot => timePassed(snapshot, now, most).facts

interface Asked {
  accountId: string
  now: number
}
type Found = Omit<PlannedRow, "mustAnswer" | "asksAbout" | "otherId">

const otherSide = ({ accountId, toAccountId }: Entry, id: string): string | null =>
  accountId === id ? toAccountId : accountId

/** The dates of items that are open, and those that the app took as settled. */
function datesOf(facts: MoneySnapshot, { accountId, now }: Asked): Found[] {
  const { today, items, assumed } = facts
  const touches = (one: Pick<Entry, "accountId" | "toAccountId">) =>
    one.accountId === accountId || one.toAccountId === accountId
  const rowFor = (entry: Entry, about: { id: string; name: string; due: DateKey }) => ({
    ...about,
    ...{ key: waitKey(about.id, about.due), of: "date" as const, statementDate: null, entry },
    ...{ amount: entry.amount, change: changeOf(entry, accountId) },
  })

  const open = items
    .filter(({ item }) => touches(item))
    .flatMap((state) =>
      openOccurrences(state, today, addDays(today, daysAround)).map(({ due }) => ({
        ...{ item: state.item, due },
      })),
    )
    .flatMap(({ item, due }) => {
      // Each is asked about for itself, so another payment to the same loan takes nothing from it.
      const { amount } = item
      const id = waitKey(item.id, due)
      const comesIn = changeOf(entryFor(item, { id, amount, date: today, now }), accountId) > 0
      // An account that was looked at since had it already, as far as its own figure goes.
      const isSeen = [item.accountId, item.toAccountId]
        .flatMap((side) => stateOf(facts, side)?.check ?? [])
        .some(({ date }) => date > due)
      const date = comesIn && due < today && !isSeen ? due : today
      const entry = cappedBy(facts, entryFor(item, { id, amount, date, now }))
      if (entry.amount === 0 || waitsForMore(entry, facts)) return []
      const about = { id: item.id, name: item.name, due }
      return [{ ...rowFor(entry, about), happened: false, isFar: due > today }]
    })
  const settled = assumed.filter(touches).flatMap((entry) => {
    const state = items.find(({ item }) => item.id === entry.itemId)
    const due = state?.settlements.find(({ transactionId }) => transactionId === entry.id)?.date
    if (state === undefined || due === undefined || due < addDays(today, -daysAround)) return []
    const about = { id: state.item.id, name: state.item.name, due }
    return [{ ...rowFor(entry, about), happened: true, isFar: false }]
  })
  return [...open, ...settled]
}

/** The payment of an open bill, by the account that pays it. */
export const billPayment = (
  { accountId: toAccountId }: Pick<CardFacts, "accountId">,
  known: Pick<Entry, "id" | "accountId" | "amount" | "date"> & { now: number },
): Entry => {
  const { now: enteredAt, ...own } = known
  return {
    ...own,
    ...{ kind: "move", toAccountId, enteredAt, note: "", categoryId: null, goalId: null },
    ...{ itemId: null, assumed: false, beforeCheck: false, toBeforeCheck: false },
    ...{ nextBill: false, notForBill: false },
  }
}

/** The bills of cards that wait to be paid, and those that the app took as paid. */
function billsOf(facts: MoneySnapshot, { accountId, now }: Asked): Found[] {
  const { today, cards, assumed } = facts
  return cards.flatMap((card) => {
    const { accountId: id } = card
    const name = stateOf(facts, id)?.account.name ?? ""
    const rowFor = (entry: Entry, due: DateKey, statementDate: DateKey) => ({
      ...{ key: waitKey(id, statementDate), of: "bill" as const, id, name, due, statementDate },
      ...{ entry, amount: entry.amount, change: changeOf(entry, accountId) },
    })
    const open = openBill(cardBills(card, today))
    const unpaid = open && {
      ...rowFor(
        billPayment(card, {
          id: waitKey(id, open.statementDate),
          ...{ accountId: open.paidFromId, amount: open.left, date: today, now },
        }),
        open.dueDate,
        open.statementDate,
      ),
      ...{ happened: false, isFar: false },
    }
    const taken = assumed
      .filter((entry) => isGuess(entry, card))
      .flatMap((entry) => {
        const bill = card.bills.find(({ dueDate }) => dueDate === entry.date)
        if (bill === undefined) return []
        const isFar = bill.dueDate < addDays(today, -daysAround)
        return [{ ...rowFor(entry, bill.dueDate, bill.statementDate), happened: true, isFar }]
      })
    return [...(unpaid ? [unpaid] : []), ...taken].filter(({ change }) => change !== 0)
  })
}

/** What an account holds as far as the app knows. */
export const heldBy = (facts: MoneySnapshot, accountId: string): Paise =>
  stateOf(facts, accountId)?.balance ?? 0

/** The other account of a payment, if "Was this before you checked?" makes a difference there. */
function askedAbout(
  facts: MoneySnapshot,
  { entry, happened }: Found,
  accountId: string,
): CheckRow["asksAbout"] {
  if (happened) return null
  const state = stateOf(facts, otherSide(entry, accountId))
  const isAsked =
    state !== undefined &&
    countsAfter(state.check, entry) &&
    !countsAfter(state.check, { ...entry, beforeCheck: true, toBeforeCheck: true })
  return isAsked ? { id: state.account.id, name: state.account.name } : null
}

/**
 * Whether the figure speaks against what the app believes of a row: it is off in the direction that
 * a mistake there would give, by at least half of what that would be.
 */
const speaksAgainst = (off: Paise, { change, happened }: Pick<CheckRow, "change" | "happened">) => {
  const mistake = happened ? 0 - change : change
  return off !== 0 && off > 0 === mistake > 0 && 2 * Math.abs(off) >= Math.abs(mistake)
}

/**
 * Everything that the figure of an account can say something about, what leaves it first. `facts` are
 * those of `withTimePassed`, and `amount` is null while nobody has typed one.
 */
export function plannedRows(
  facts: MoneySnapshot,
  { amount, ...asked }: Asked & { amount: Paise | null },
): readonly PlannedRow[] {
  const off = amount === null ? 0 : amount - heldBy(facts, asked.accountId)
  return [...datesOf(facts, asked), ...billsOf(facts, asked)]
    .map((row) => ({
      ...row,
      otherId: otherSide(row.entry, asked.accountId),
      mustAnswer: speaksAgainst(off, row),
      asksAbout: askedAbout(facts, row, asked.accountId),
    }))
    .toSorted((a, b) => {
      if (a.change < 0 !== b.change < 0) return a.change < 0 ? -1 : 1
      const [one, other] = [`${a.due} ${a.key}`, `${b.due} ${b.key}`]
      return one < other ? -1 : one > other ? 1 : 0
    })
}

/**
 * Those that somebody sees. What is far off only when it has to be answered, and an open bill not
 * beside a planned transfer to its card, as they are the same money.
 */
export function rowsShown(rows: readonly PlannedRow[]): readonly PlannedRow[] {
  const near = rows.filter(({ isFar, mustAnswer }) => !isFar || mustAnswer)
  return near.filter(
    (row) =>
      row.of === "date" ||
      row.happened ||
      !near.some(
        (other) => other.of === "date" && !other.happened && other.entry.toAccountId === row.id,
      ),
  )
}

/** The moment of a check that is made now: after everything that was looked at or typed today. */
export const momentIn = ({ accounts, today }: MoneySnapshot, now: number): number =>
  accounts
    .map(({ check }: { check: BalanceCheck }) => (check.date === today ? check.checkedAt + 1 : 0))
    .reduce((latest, one) => Math.max(latest, one), now)
