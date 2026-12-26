import { changeAhead, isLoanPayment, type StoredItem } from "@/modules/timeline/domain"
import type { Change } from "@/shared/commit"
import { addDays, addMonths, type DateKey } from "@/shared/date"
import { newId } from "@/shared/id"
import { invariant } from "@/shared/invariant"
import type { Paise } from "@/shared/money"
import { type Loan, nextOn } from "../domain"
import type { MoneyRows, StoredLists } from "./ports"
import { newRow } from "./rows"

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
const termsIn = (item: StoredItem): Terms => {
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

/** Whether it ended before its first day, because its loan was closed. */
const neverHeld = ({ startsOn, endsOn }: StoredItem) => endsOn !== null && endsOn < startsOn

/** What a loan costs, with the terms that held before. Null for an account that is no loan. */
export function loanIn(payments: readonly StoredItem[]): Loan | null {
  const [now, ...before] = payments
  if (now === undefined) return null
  const costs = (item: StoredItem) => ({
    rateBps: item.rateBps,
    paymentDay: dayOf(item),
    since: item.startsOn,
  })
  const earlier = before
    .toReversed()
    .flatMap((item) => (item.endsOn === null ? [] : [{ ...costs(item), until: item.endsOn }]))
  return { ...costs(now), earlier }
}

type ItemChange = Change<Pick<MoneyRows, "items">>
const insert = (row: StoredItem): ItemChange => ({ op: "insert", table: "items", row })
const update = (before: StoredItem, change: Partial<StoredItem>): ItemChange => ({
  op: "update",
  table: "items",
  before,
  after: { ...before, ...change },
})

/** A payment that is on its next day after today for the first time. */
export function newPayment(loanId: string, terms: Terms, today: DateKey): StoredItem {
  return {
    ...newRow(),
    seriesId: loanId,
    entryKind: "move",
    label: "loan",
    toAccountId: loanId,
    categoryId: null,
    startsOn: nextOn(terms.day, today),
    endsOn: null,
    isMainIncome: false,
    trialEnds: null,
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
function firstDay(next: DateKey, day: number, today: DateKey): DateKey {
  const sameMonth = addMonths(next, 0, day)
  return sameMonth > today ? sameMonth : nextOn(day, today)
}

/**
 * Changes what a loan costs from its next payment on. What was paid and charged before keeps its
 * figures, so the payment that held until then ends, and another one follows it.
 */
export function changePayment(
  [item, previous]: readonly [StoredItem, ...StoredItem[]],
  terms: Terms,
  today: DateKey,
): ItemChange[] {
  const old = termsIn(item)
  const isSame =
    old.amount === terms.amount &&
    old.paidFromId === terms.paidFromId &&
    old.day === terms.day &&
    old.rateBps === terms.rateBps
  if (isSame) return old.name === terms.name ? [] : [update(item, { name: terms.name })]

  // Of a closed loan. The new terms wait until the loan comes back.
  if (item.status === "ended") {
    if (neverHeld(item)) {
      return [
        update(item, { ...columnsOf(terms), startsOn: nextOn(terms.day, today), endsOn: today }),
      ]
    }
    const waiting = newPayment(item.seriesId, terms, today)
    return [insert({ ...waiting, status: "ended", endsOn: today })]
  }

  // One that has never happened has no past to keep. It stands for the date that the one before it
  // would have had next.
  if (item.startsOn > today) {
    if (previous === undefined || previous.endsOn === null) {
      return [update(item, { ...columnsOf(terms), startsOn: nextOn(terms.day, today) })]
    }
    const next = nextOn(dayOf(previous), previous.endsOn)
    const startsOn = firstDay(next, terms.day, today)
    const endsOn = addDays(startsOn, -1)
    return [
      ...(endsOn < previous.endsOn ? [update(previous, { endsOn })] : []),
      update(item, { ...columnsOf(terms), startsOn }),
    ]
  }

  const next = nextOn(old.day, today)
  const startsOn = firstDay(next, terms.day, today)
  const change = { ...newRow(), ...columnsOf(terms), startsOn }
  const { ended, started } = changeAhead(item, startsOn < next ? startsOn : next, newId(), change)
  return [update(item, ended), insert(started)]
}

/** The payment of a loan that comes back, from its next day on. */
export function resumePayment(item: StoredItem, today: DateKey): ItemChange {
  const terms = termsIn(item)
  if (!neverHeld(item)) return startPayment(item.seriesId, terms, today)
  const startsOn = item.startsOn > today ? item.startsOn : nextOn(terms.day, today)
  return update(item, { startsOn, endsOn: null, status: "active" })
}
