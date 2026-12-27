import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { type CardBill, isInTime, leftWhenDue, withEntryOnBill } from "./card-bills"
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

/** What there was to pay of a bill beside what is assumed for it, and who paid that. */
function byPeople(bill: CardBill, guesses: readonly Guess[]) {
  const payments = bill.payments.filter(({ id }) => guesses.every((guess) => guess.id !== id))
  const inTime = payments.filter((payment) => isInTime(payment, bill))
  return { payments, room: inTime.reduce((sum, { amount }) => sum + amount, leftWhenDue(bill)) }
}

/**
 * How much of each payment was for the bill. All that was entered before the app took the rest as
 * paid is. One that came later is for something else, but one that was moved to another day looks
 * as if it came later too. So as long as something is missing, the one that is just that comes
 * first, and then the others by their day.
 */
function partsOf(bill: CardBill, guesses: readonly Guess[]): ReadonlyMap<string, Paise> {
  const { payments, room } = byPeople(bill, guesses)
  const until = Math.max(...guesses.map(({ enteredAt }) => enteredAt))
  const known = payments.filter(({ enteredAt }) => enteredAt < until)
  const missing = known.reduce((rest, { amount }) => rest - amount, room)
  const later = payments
    .filter(({ enteredAt }) => enteredAt >= until)
    .toSorted((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  const [exact, others] = [
    later.filter(({ amount }) => amount === missing).slice(0, 1),
    later.filter(({ amount }) => amount !== missing),
  ]
  let rest = Math.max(0, room)
  return new Map(
    [...known, ...exact, ...others].map(({ id, amount }) => {
      const part = Math.min(rest, amount)
      rest -= part
      return [id, part]
    }),
  )
}

/**
 * Takes from the assumed payments of a bill what a correction made too much of them, the last one
 * first. Together with what people paid of the bill they are never more than there was to pay when
 * it was due. What a person changes on a payment of the bill is about the bill as well.
 */
export function loweredFor(
  guesses: readonly Guess[],
  [before, after]: readonly [CardBill, CardBill],
): readonly Lowered[] {
  if (guesses.length === 0) return []
  const [was, is] = [byPeople(before, guesses), byPeople(after, guesses)]
  const parts = partsOf(before, guesses)
  const paid = was.payments.reduce((sum, { id, amount }) => {
    const part = parts.get(id) ?? 0
    const now = is.payments.find((payment) => payment.id === id)
    return part === 0 || now === undefined ? sum : sum + Math.max(0, part + now.amount - amount)
  }, 0)
  let rest = Math.max(0, paid - is.room - Math.max(0, -was.room))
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
