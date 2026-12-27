import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { type CardBill, withEntryOnBill } from "./card-bills"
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
 * By how much more was assumed for a bill than there was to pay: more than the bill says, or than
 * the card owed when it was due, as after a refund.
 */
function tooMuch({ amount, paid, atDue }: CardBill, guesses: readonly Guess[]): Paise {
  const assumed = guesses.reduce((sum, guess) => sum + guess.amount, 0)
  const inCredit = Math.min(assumed, Math.max(0, atDue?.balance ?? 0))
  return Math.max(inCredit, paid - Math.max(0, amount))
}

/** Takes from the assumed payments of a bill what became too much of them, the last one first. */
export function loweredFor(
  guesses: readonly Guess[],
  [before, after]: readonly [CardBill, CardBill],
  /** What a person has paid of it in the same step. */
  added: Paise = 0,
): readonly Lowered[] {
  let rest = Math.max(0, tooMuch(after, guesses) - tooMuch(before, guesses) - added)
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
  return bills.reduce<readonly Lowered[]>((all, bill) => {
    const guesses = assumedFor(open, bill)
    if (guesses.length === 0) return all
    const known = all.flatMap(({ id, amount }) => {
      const before = open.find((guess) => guess.id === id)
      return before ? [{ before, after: amount === 0 ? null : { ...before, amount } }] : []
    })
    const [now = bill] = billsAfter([bill], [...steps, ...known], today)
    const added = steps.reduce(
      (sum, { before, after }) =>
        pays(before, bill) || !pays(after, bill) ? sum : sum + (after?.amount ?? 0),
      0,
    )
    return [...all, ...loweredFor(guesses, [bill, now], added)]
  }, [])
}
