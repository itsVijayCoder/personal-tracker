import {
  changeAhead,
  isLoanPayment,
  occurrences,
  openOccurrences,
  type StoredItem,
} from "@/modules/timeline/domain"
import type { Change } from "@/shared/commit"
import { addDays, addMonths, type DateKey } from "@/shared/date"
import { newId } from "@/shared/id"
import { invariant } from "@/shared/invariant"
import type { Paise } from "@/shared/money"
import { type Loan, nextOn } from "../domain"
import { stateOf } from "./items"
import type { MoneyRows, StoredLists } from "./ports"
import { newRow } from "./rows"
import { reopenedWith } from "./settlements"

/** What a loan costs. It is stored with its payment, so that the horizon knows it too. */
export interface Terms {
  name: string
  amount: Paise
  day: number
  paidFromId: string
  rateBps: number | null
}

/** The payments of a loan, the one that holds now or held last first. */
export const paymentsOf = ({ items }: Pick<StoredLists, "items">, loanId: string) =>
  items.filter((item) => isLoanPayment(item) && item.toAccountId === loanId)

const dayOf = ({ rule }: StoredItem): number => {
  invariant("day" in rule, "a loan that is not paid once a month")
  return rule.day
}
export const termsIn = (item: StoredItem): Terms => {
  const { name, amount, accountId: paidFromId, rateBps } = item
  return { name, amount, day: dayOf(item), paidFromId, rateBps }
}
const columnsOf = ({ name, amount, day, paidFromId, rateBps }: Terms) =>
  ({
    name,
    amount,
    rateBps,
    accountId: paidFromId,
    rule: { repeats: "month", every: 1, day },
  }) satisfies Partial<StoredItem>

/**
 * A payment is a part of its loan, for whoever has the form of the loan open. So a change of it is
 * one of the loan too, and that form is refused.
 */
export const ofLoan = ({ accounts }: Pick<StoredLists, "accounts">, loanId: string) =>
  accounts
    .filter(({ id }) => id === loanId)
    .map((row): Change<MoneyRows> => ({ op: "update", table: "accounts", before: row, after: row }))

/** Whether it ended before its first day, because its loan was closed, and that is still to come. */
const neverHeld = ({ startsOn, endsOn }: StoredItem, today: DateKey) =>
  endsOn !== null && endsOn < startsOn && startsOn > today

const later = (one: DateKey, other: DateKey): DateKey => (one > other ? one : other)

/** What a loan costs, with the terms that held before. Null for an account that is no loan. */
export function loanIn(payments: readonly StoredItem[]): Loan | null {
  const [now, ...before] = payments
  if (now === undefined) return null
  const costs = (item: StoredItem) => ({
    rateBps: item.rateBps,
    paymentDay: dayOf(item),
    since: item.startsOn,
  })
  return { ...costs(now), earlier: before.toReversed().map(costs) }
}

type ItemChange = Change<Pick<MoneyRows, "items">>
const insert = (row: StoredItem): ItemChange => ({ op: "insert", table: "items", row })
const update = (before: StoredItem, change: Partial<StoredItem>): ItemChange => ({
  op: "update",
  table: "items",
  before,
  after: { ...before, ...change },
})

type Settled = Pick<StoredLists, "settlements">

/** The days of a payment that are settled, and those that wait for a person. */
const saidOf = ({ settlements }: Settled, item: StoredItem) =>
  settlements
    .filter(({ itemId }) => itemId === item.id)
    // One that waited before its day changed is no day of it any more. Its row stays, as a correction
    // or Undo can bring that day back.
    .filter(({ date, result }) => result !== "reopened" || occurrences(item, date, date).length > 0)

/**
 * The last day that is over for a loan: today, or a later one whose payment was made already. So is
 * one that still waits for a person in a payment that has an end, as that one keeps it.
 */
const lastDone = (stored: Settled, payments: readonly StoredItem[], today: DateKey): DateKey =>
  payments
    .flatMap((item) =>
      saidOf(stored, item).filter(({ result }) => result !== "reopened" || item.endsOn !== null),
    )
    .reduce((last, { date }) => later(last, date), today)

/** A payment that is on its next day after a date for the first time. */
export function newPayment(loanId: string, terms: Terms, after: DateKey): StoredItem {
  return {
    ...newRow(),
    seriesId: loanId,
    entryKind: "move",
    label: "loan",
    toAccountId: loanId,
    categoryId: null,
    goalId: null,
    startsOn: nextOn(terms.day, after),
    endsOn: null,
    isMainIncome: false,
    trialEnds: null,
    since: null,
    tracksUse: false,
    cancelUrl: null,
    status: "active",
    clientId: null,
    ...columnsOf(terms),
  }
}
export const startPayment = (...given: Parameters<typeof newPayment>): ItemChange =>
  insert(newPayment(...given))

/** The first day of new terms: in the month of the next payment, or a month later if it is over. */
function firstDay(next: DateKey, day: number, after: DateKey): DateKey {
  const sameMonth = addMonths(next, 0, day)
  return sameMonth > after ? sameMonth : nextOn(day, after)
}

/** The same for terms that follow on a payment that has ended, so that no month comes twice. */
const firstAfter = (previous: StoredItem | undefined, day: number, after: DateKey): DateKey =>
  previous === undefined || previous.endsOn === null
    ? nextOn(day, after)
    : firstDay(nextOn(dayOf(previous), previous.endsOn), day, after)

/** The same for a payment that has not begun. It never leaves out the month in which it was to begin. */
function firstInstead(
  { startsOn }: StoredItem,
  ...[previous, day, after]: Parameters<typeof firstAfter>
): DateKey {
  const [own, next] = [firstDay(startsOn, day, after), firstAfter(previous, day, after)]
  return own < next ? own : next
}

/**
 * Changes what a loan costs from its next payment on. What was paid and charged before keeps its
 * figures, so the payment that held until then ends, and another one follows it.
 */
function changePayment(
  stored: Settled,
  payments: readonly [StoredItem, ...StoredItem[]],
  terms: Terms,
  today: DateKey,
): ItemChange[] {
  const [item, previous] = payments
  const done = lastDone(stored, payments, today)
  const old = termsIn(item)
  const isSame =
    old.amount === terms.amount &&
    old.paidFromId === terms.paidFromId &&
    old.day === terms.day &&
    old.rateBps === terms.rateBps
  if (isSame) return old.name === terms.name ? [] : [update(item, { name: terms.name })]

  // Of a closed loan. The new terms wait until the loan comes back.
  if (item.status === "ended") {
    const held = payments.find((one) => !neverHeld(one, today))
    const waits = {
      ...{ ...columnsOf(terms), endsOn: today },
      startsOn: neverHeld(item, today)
        ? firstInstead(item, held, terms.day, done)
        : firstAfter(held, terms.day, done),
    }
    return neverHeld(item, today)
      ? [update(item, waits)]
      : [insert({ ...newPayment(item.seriesId, terms, done), ...waits, status: "ended" })]
  }

  // One that has never happened has no past to keep. It stands for the date that the one before it
  // would have had next.
  if (item.startsOn > done) {
    const startsOn = firstInstead(item, previous, terms.day, done)
    const endsOn = addDays(startsOn, -1)
    return [
      ...(previous !== undefined && previous.endsOn !== null && endsOn < previous.endsOn
        ? [update(previous, { endsOn })]
        : []),
      update(item, { ...columnsOf(terms), startsOn }),
    ]
  }

  const next = nextOn(old.day, done)
  const startsOn = firstDay(next, terms.day, done)
  const change = { ...newRow(), ...columnsOf(terms), startsOn }
  const { ended, started } = changeAhead(item, startsOn < next ? startsOn : next, newId(), change)
  return [update(item, ended), insert(started)]
}

/**
 * The same with what somebody said of days that go to the payment that follows, or that are other
 * days now.
 */
export function withTerms(
  stored: Settled,
  payments: readonly [StoredItem, ...StoredItem[]],
  terms: Terms,
  today: DateKey,
): Change<MoneyRows>[] {
  return changePayment(stored, payments, terms, today).flatMap((change): Change<MoneyRows>[] => {
    if (change.op !== "insert" && change.op !== "update") return [change]
    const next = change.op === "insert" ? change.row : change.after
    const isMoved = change.op === "insert" || change.before.startsOn !== next.startsOn
    return [change, ...(isMoved ? reopenedWith(stored, payments[0], next) : [])]
  })
}

/**
 * The payment of a loan that is closed. It ends today, or with the last of its days of which
 * something was said already, so that this is not lost.
 */
export function endPayment(stored: Settled, item: StoredItem, today: DateKey): ItemChange {
  const last = saidOf(stored, item).reduce((day, { date }) => later(day, date), today)
  const endsOn = item.endsOn !== null && item.endsOn < last ? item.endsOn : last
  return update(item, { status: "ended", endsOn })
}

/**
 * The payment of a loan that comes back, from its next day on. The days that passed while it was
 * closed are left out. One that is not over yet waits for a person, as does one that somebody opened
 * again. `opened` are the payments of which a date is no longer settled by what happens now, and
 * `terms` what somebody says that it costs when they start it again. It begins on the day that they
 * say then, also in a month that was paid.
 */
export function resumePayment(
  stored: Pick<StoredLists, "items" | "settlements">,
  payments: readonly [StoredItem, ...StoredItem[]],
  {
    today,
    opened = new Set(),
    terms,
  }: { today: DateKey; opened?: ReadonlySet<string>; terms?: Terms },
): ItemChange[] {
  const [item] = payments
  const done = lastDone(stored, payments, today)
  const isWaiting = (one: StoredItem) =>
    opened.has(one.id) ||
    (one.endsOn !== null &&
      openOccurrences(stateOf(stored, one, today), today, later(today, one.endsOn)).some(
        ({ due, reopened }) => reopened || due >= today,
      ))
  const waiting = payments.filter(isWaiting).map(goOn)
  if (!neverHeld(item, today)) {
    const after = later(done, item.endsOn ?? done)
    return [...waiting, startPayment(item.seriesId, terms ?? termsIn(item), after)]
  }
  const held = payments.find((one) => !neverHeld(one, today))
  const startsOn =
    terms === undefined
      ? firstInstead(item, held, dayOf(item), done)
      : nextOn(terms.day, later(done, held?.endsOn ?? done))
  const again = {
    ...(terms && columnsOf(terms)),
    startsOn,
    endsOn: null,
    status: "active",
  } as const
  return [...waiting, update(item, again)]
}

/** A payment that has ended waits for a person again, on the days that it had. */
export const goOn = (item: StoredItem): ItemChange => update(item, { status: "active" })
