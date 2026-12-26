import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import type { BillInput, CardBill, EntrySaved, PayBillInput, StoredEntry } from "../domain"
import { type CardAfter, cardsAfter } from "./after"
import type { MoneyPorts, MoneyReader, StoredLists } from "./ports"
import { entryChange, entryToStore } from "./save-entry"
import { nothingStored, storeEntries } from "./store-entries"

/** The payments of a bill that the app made up itself. They give way to what a person says. */
const assumedFor = (
  { cardEntries }: StoredLists,
  { accountId, dueDate }: CardBill,
): readonly StoredEntry[] =>
  cardEntries.filter(
    ({ assumed, kind, toAccountId, itemId, date }) =>
      assumed &&
      kind === "move" &&
      toAccountId === accountId &&
      itemId === null &&
      date === dueDate,
  )

const taken = (before: StoredEntry) => ({ before, after: null })
const deletion = (before: StoredEntry) => ({ op: "delete", table: "transactions", before }) as const

/** One bill of a card, and all bills of that card from the same moment. */
export function billIn(
  cards: readonly CardAfter[],
  { cardId, statementDate }: BillInput,
): { card: CardAfter; bill: CardAfter["bills"][number] } {
  const card = cards.find(({ account }) => account.id === cardId)
  const bill = card?.bills.find((one) => one.statementDate === statementDate)
  if (card === undefined || bill === undefined) {
    throw new AppError("rule", "This bill is not there any more.")
  }
  return { card, bill }
}

const paidAlready = () =>
  new AppError(
    "conflict",
    "This bill is paid already. You will find the payment under All entries.",
  )

type Ports = Pick<MoneyPorts, "commit"> & { money: Pick<MoneyReader, "listsAndEntry"> }

/**
 * Pays a bill, whole or in part, with a transfer to its card. What was assumed gives way to it,
 * whether the money left earlier or later. What is left is worked out here, and never taken from
 * the screen: a whole payment that does not fit any more is refused.
 */
export const makePayBill =
  ({ money, commit }: Ports): UseCase<PayBillInput, EntrySaved> =>
  async ({ entry: input, whole, ...asked }, context) => {
    const { today } = context
    const { stored, entry: known, paidBills } = await money.listsAndEntry(today, input.id)
    if (input.kind !== "move" || input.toAccountId !== asked.cardId) {
      throw new AppError("rule", "This does not go to the card.")
    }
    const step = entryToStore(stored, known, input, context)
    const before = step?.before ?? (step === null ? (known?.row ?? null) : null)
    const after = step?.after ?? before
    // The same request again. What was assumed since is about the rest.
    if (step === null && input.version === 0) return nothingStored(stored, [before], today)
    if (known?.settlement) throw new AppError("rule", "This entry pays something else already.")

    const assumed = assumedFor(stored, billIn(cardsAfter(stored, [], today), asked).bill)
    const others = assumed.filter(({ id }) => id !== before?.id).map(taken)
    // As if nobody had paid it yet, neither the app nor this entry before it was changed.
    const without = before === null ? others : [...others, taken(before)]
    const { card, bill } = billIn(cardsAfter(stored, without, today), asked)
    if (input.date <= bill.statementDate) {
      throw new AppError(
        "rule",
        "The bill counts what was paid up to its last day. Choose a later day.",
        { date: "Choose a later day." },
      )
    }
    // A check of the card can say that nothing is left before anybody has recorded the payment.
    if (bill.amount <= bill.paid) throw paidAlready()
    if (whole && card.bills.some((one) => one.left > 0 && one.statementDate < bill.statementDate)) {
      throw new AppError("rule", "An older bill of this card is still open. Pay that one first.")
    }
    if (whole && input.amount !== bill.left) {
      throw new AppError("conflict", "What is left on this bill has changed. Look at it again.")
    }
    const steps = [...others, { before, after }]
    const changes = [
      ...(step === null ? [] : [entryChange(step)]),
      ...others.map(({ before: guess }) => deletion(guess)),
    ]
    return storeEntries({ commit }, stored, { steps, paidBills, changes }, context)
  }

/** Says that a bill is not paid yet: what was assumed is taken back, and is never assumed again. */
export const makeReopenBill =
  ({ money, commit }: MoneyPorts): UseCase<BillInput, EntrySaved> =>
  async (asked, context) => {
    const { today } = context
    const stored = await money.lists(today)
    const { card, bill } = billIn(cardsAfter(stored, [], today), asked)
    const steps = assumedFor(stored, bill).map(taken)
    if (steps.length === 0) {
      if (bill.left === 0) throw paidAlready()
      if (bill.reopened) return nothingStored(stored, [], today)
    }
    const changes = steps.map(({ before }) => deletion(before))
    const about = { steps, changes, paidBills: [], reopened: asked, label: card.account.name }
    return storeEntries({ commit }, stored, about, context)
  }
