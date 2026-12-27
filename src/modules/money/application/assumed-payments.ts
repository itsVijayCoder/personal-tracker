import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { CardBill, StoredEntry } from "../domain"
import { cardsAfter, type EntryStep } from "./after"
import type { StoredLists } from "./ports"

type Billed = Pick<CardBill, "accountId" | "dueDate">

/** The payments of a bill that the app made up itself. They give way to what a person says. */
export const assumedFor = (
  { cardEntries }: Pick<StoredLists, "cardEntries">,
  { accountId, dueDate }: Billed,
): readonly StoredEntry[] =>
  cardEntries.filter(
    ({ assumed, kind, toAccountId, itemId, date }) =>
      assumed &&
      kind === "move" &&
      toAccountId === accountId &&
      itemId === null &&
      date === dueDate,
  )

/** Lowers some assumed payments by an amount, the last one first, and takes away what is zero. */
export function lowered(guesses: readonly StoredEntry[], by: Paise): EntryStep[] {
  let rest = by
  return guesses
    .toSorted((a, b) => b.enteredAt - a.enteredAt)
    .flatMap((before) => {
      const less = Math.min(rest, before.amount)
      rest -= less
      if (less === 0) return []
      const amount = before.amount - less
      return [{ before, after: amount === 0 ? null : { ...before, amount } }]
    })
}

/** What was paid beyond a bill, as with something ahead for the next one. */
export const paidBeyond = ({ amount, paid }: Pick<CardBill, "amount" | "paid">): Paise =>
  Math.max(0, paid - Math.max(0, amount))

const pays = (entry: StoredEntry | null, { accountId, statementDate }: CardBill) =>
  entry?.kind === "move" && entry.toAccountId === accountId && entry.date > statementDate

/**
 * An assumed payment is for what is left on a bill, never more. So when a person corrects the bill,
 * or what was paid of it before, the assumed rest goes down with it. When more is left instead, the
 * job takes that as paid as well. A payment that is new is no correction: whether it takes the place
 * of an assumed one is asked before.
 */
export function assumedLess(
  stored: StoredLists,
  steps: readonly EntryStep[],
  today: DateKey,
): EntryStep[] {
  const taken = new Set(steps.map(({ before }) => before?.id))
  const cardEntries = stored.cardEntries.filter(({ assumed, id }) => assumed && !taken.has(id))
  if (cardEntries.length === 0) return []
  const billsAfter = (some: readonly EntryStep[]) =>
    cardsAfter(stored, some, today).flatMap(({ bills }) => bills)
  const now = billsAfter(steps)
  return billsAfter([]).flatMap((bill, index) => {
    const guesses = assumedFor({ cardEntries }, bill)
    const then = now[index]
    if (guesses.length === 0 || then === undefined) return []
    const added = steps.reduce(
      (sum, { before, after }) =>
        pays(before, bill) || !pays(after, bill) ? sum : sum + (after?.amount ?? 0),
      0,
    )
    return lowered(guesses, Math.max(0, paidBeyond(then) - paidBeyond(bill) - added))
  })
}
