import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { type CardBill, leftWhenDue, withEntryOnBill } from "./card-bills"
import type { Entry } from "./entry"

/** The payments of a bill that the app made up itself. They give way to what a person says. */
export const assumedFor = <
  E extends Pick<Entry, "assumed" | "kind" | "toAccountId" | "itemId" | "date">,
>(
  entries: readonly E[],
  { accountId, dueDate }: Pick<CardBill, "accountId" | "dueDate">,
): readonly E[] =>
  entries.filter(
    ({ assumed, kind, toAccountId, itemId, date }) =>
      assumed &&
      kind === "move" &&
      toAccountId === accountId &&
      itemId === null &&
      date === dueDate,
  )

/** An assumed payment with the amount that it is to have. At zero it goes. */
export interface Lowered {
  id: string
  amount: Paise
}
type Guess = Pick<Entry, "id" | "amount" | "enteredAt">

/**
 * Takes from the assumed payments of a bill what a correction made too much of them, the last one
 * first. Together with what a person paid of the bill later, they are never more than was left on it
 * when it was due. A later payment that was more than that is for something else, and stays so.
 */
export function loweredFor(
  guesses: readonly Guess[],
  [before, after]: readonly [CardBill, CardBill],
): readonly Lowered[] {
  const paidOfIt = Math.min(before.paidLate, Math.max(0, leftWhenDue(before)))
  const paidNow = paidOfIt === before.paidLate ? after.paidLate : Math.min(paidOfIt, after.paidLate)
  const tooMuch = Math.max(0, paidOfIt - leftWhenDue(before))
  let rest = Math.max(0, paidNow - leftWhenDue(after) - tooMuch)
  return guesses
    .toSorted((a, b) => b.enteredAt - a.enteredAt)
    .flatMap(({ id, amount }) => {
      const less = Math.min(rest, amount)
      rest -= less
      return less === 0 ? [] : [{ id, amount: amount - less }]
    })
}

interface Step {
  before: Entry | null
  after: Entry | null
}

/** The bills once some entries are changed. */
export const billsAfter = (
  bills: readonly CardBill[],
  steps: readonly Step[],
  today: DateKey,
): readonly CardBill[] =>
  bills.map((bill) =>
    steps.reduce((one, { before, after }) => {
      const without = before === null ? one : withEntryOnBill(one, before, -1, today)
      return after === null ? without : withEntryOnBill(without, after, 1, today)
    }, bill),
  )

const pays = (entry: Entry | null, { accountId, statementDate }: CardBill) =>
  entry?.kind === "move" && entry.toAccountId === accountId && entry.date > statementDate

/**
 * An assumed payment is for what is left on a bill, never more. So when a person corrects the bill,
 * or what reached the card before it was due, the assumed rest goes down with it. When more is left
 * instead, the job takes that as paid as well. A payment that is new is no correction: whether it
 * takes the place of an assumed one is asked before.
 *
 * The bills of a card are in order, as each holds what was left on the one before.
 */
export function assumedLess(
  bills: readonly CardBill[],
  assumed: readonly Entry[],
  { steps, today }: { steps: readonly Step[]; today: DateKey },
): readonly Lowered[] {
  const taken = new Set(steps.map(({ before }) => before?.id))
  const open = assumed.filter(({ id }) => !taken.has(id))
  const correct = (bill: CardBill, { before, after }: Step): Step =>
    !pays(before, bill) && pays(after, bill) ? { before, after: null } : { before, after }
  return bills.reduce<readonly Lowered[]>((all, bill) => {
    const guesses = assumedFor(open, bill)
    if (guesses.length === 0) return all
    const known = all.flatMap(({ id, amount }) => {
      const before = open.find((guess) => guess.id === id)
      return before ? [{ before, after: amount === 0 ? null : { ...before, amount } }] : []
    })
    const corrections = steps.map((step) => correct(bill, step))
    const [now = bill] = billsAfter([bill], [...corrections, ...known], today)
    return [...all, ...loweredFor(guesses, [bill, now])]
  }, [])
}
