import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import {
  type BillInput,
  type CardBill,
  cardBills,
  type CardFacts,
  type EntrySaved,
  type PayBillInput,
  type ReopenBillInput,
} from "../domain"
import { toCard } from "./answers"
import { cardsIn } from "./cards"
import type { MoneyPorts } from "./ports"
import { type EntryPorts, storeTyped } from "./save-entry"
import { nothingStored, storeMoney } from "./store"

/** One of the last bills of a card. */
export function billIn(
  cards: readonly CardFacts[],
  { cardId, statementDate }: BillInput,
  today: BillInput["statementDate"],
): CardBill {
  const facts = cards.find(({ accountId }) => accountId === cardId)
  const bills = facts ? cardBills(facts, today) : []
  const bill = bills.find((one) => one.statementDate === statementDate)
  if (bill === undefined) throw new AppError("rule", "This bill is not there any more.")
  return bill
}

const paidAlready = () =>
  new AppError(
    "conflict",
    "This bill is paid already. You will find the payment under All entries.",
  )

/**
 * Pays all that is left on a bill, with a new transfer to its card. What the app took as paid gives
 * way to it. What is left is worked out here, and never taken from the screen: a payment that does
 * not fit any more is refused.
 */
export const makePayBill =
  ({ money, commit }: EntryPorts): UseCase<PayBillInput, EntrySaved> =>
  async ({ entry: input, fromGoals: from, ...asked }, context) => {
    const { today } = context
    if (input.kind !== "move" || input.toAccountId !== asked.cardId) {
      throw new AppError("rule", "This does not go to the card.")
    }
    const known = await money.listsAndEntry(today, input.id, toCard(input))
    // The same request again finds its own payment, which is looked at there.
    if (known.entry === null) {
      const { taken, left } = billIn(cardsIn(known.stored, today), asked, today)
      // A check of the card can say that nothing is left before anybody has recorded the payment.
      if (taken + left === 0) throw paidAlready()
      if (input.amount !== taken + left) {
        throw new AppError("conflict", "What is left on this bill has changed. Look at it again.")
      }
    }
    const paid = { ...input, paysBill: asked.statementDate }
    return storeTyped({ commit }, known, { input: paid, from }, context)
  }

/** Says that a bill is not paid yet: what was assumed is taken back, and is never assumed again. */
export const makeReopenBill =
  ({ money, commit }: MoneyPorts): UseCase<ReopenBillInput, EntrySaved> =>
  async ({ fromGoals: from, ...asked }, context) => {
    const { today } = context
    const stored = await money.lists(today)
    const bill = billIn(cardsIn(stored, today), asked, today)
    if (bill.reopened) return nothingStored(stored, [], today)
    if (bill.taken + bill.left === 0) throw paidAlready()
    const label = stored.accounts.find(({ id }) => id === asked.cardId)?.name
    return storeMoney(
      { commit },
      stored,
      { changes: [], reopens: [asked], from, ...(label !== undefined && { label }) },
      context,
    )
  }
