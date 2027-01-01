import type { DateKey } from "@/shared/date"
import { AppError } from "@/shared/errors"
import type { Paise } from "@/shared/money"
import type { UseCase } from "@/shared/use-case"
import {
  accountProblems,
  behaviourOf,
  billOfDay,
  billsAsked,
  type EntryInput,
  type EntrySaved,
  type MoveToLoanInput,
  type StoredEntry,
} from "../domain"
import { entryChange, storedAfter } from "./after"
import { answered, toCard } from "./answers"
import { cardsIn, upToDate } from "./cards"
import { accountStates, toLists } from "./listed"
import type { StoredLists } from "./ports"
import { refuseProblems } from "./rows"
import { newAccount } from "./save-account"
import { entryToStore, type EntryPorts } from "./save-entry"
import { nothingStored, storeMoney } from "./store"

type NewLoan = NonNullable<MoveToLoanInput["newLoan"]>

const isLoan = (behaviour: NewLoan["behaviour"] | null): boolean =>
  behaviour !== null && behaviourOf(behaviour).addsInterest

/** The lists with a loan that is made for this, and what is stored for it. */
function withNewLoan(
  stored: StoredLists,
  newLoan: NewLoan,
  context: Parameters<typeof newAccount>[2],
) {
  // What it owes comes with the transfer.
  const input = { ...newLoan, opening: 0 }
  if (!isLoan(input.behaviour)) refuseProblems({ typeId: "Choose a type for loans." })
  refuseProblems(accountProblems(input, toLists(stored, context.today)))
  // It was looked at before the transfer, or that would be part of what it began with.
  const { changes } = newAccount(stored, input, { ...context, now: context.now - 1 })
  return { stored: storedAfter(stored, changes, context.today), first: changes }
}

/** What a card owes now, also once a bill is over and the job has not run yet. */
function owedOn(stored: StoredLists, cardId: string, today: DateKey): Paise {
  const card = accountStates(upToDate(stored, today), today).find(
    ({ account }) => account.id === cardId,
  )
  if (card === undefined || card.account.holder !== "me" || card.account.card === null) {
    throw new AppError("rule", "This is no card.")
  }
  return Math.max(0, 0 - card.balance)
}

/**
 * Which bill it pays, where the app took one as paid and would ask. What is owed now comes on top of
 * that one: it is on the bill of today if that is open, and on none that is known if it is not.
 */
function billPaidBy(stored: StoredLists, entry: StoredEntry, today: DateKey) {
  const facts = cardsIn(stored, today).find(({ accountId }) => accountId === entry.toAccountId)
  const asked = facts === undefined ? [] : billsAsked(facts, entry, today)
  if (facts === undefined || !asked.some(({ mustAnswer }) => mustAnswer)) return undefined
  const own = billOfDay(facts.bills, entry, facts)?.statementDate
  const isTaken = asked.some((one) => one.mustAnswer && one.bill.statementDate === own)
  return isTaken || own === undefined ? null : own
}

/**
 * "Move to a loan": one transfer from the loan to the card. It is no income and no spending. What it
 * does to the bill of the card follows from that, as for any payment.
 */
export const makeMoveToLoan =
  ({ money, commit }: EntryPorts): UseCase<MoveToLoanInput, EntrySaved> =>
  async ({ id, cardId, loanId, amount, newLoan, fromGoals: from }, context) => {
    const { today } = context
    const input: EntryInput = {
      ...{ id, version: 0, kind: "move", accountId: loanId, toAccountId: cardId, amount },
      ...{ date: today, note: "", categoryId: null, beforeCheck: false, toBeforeCheck: false },
    }
    const { stored: known, entry, oldBills } = await money.listsAndEntry(today, id, toCard(input))
    const { stored, first } =
      newLoan === null || entry !== null
        ? { stored: known, first: [] }
        : withNewLoan(known, newLoan, context)
    const typed = entryToStore(stored, entry, input, context)
    if (typed.isStored) return nothingStored(stored, [loanId, cardId], today)

    if (!isLoan(stored.accounts.find((one) => one.id === loanId)?.behaviour ?? null)) {
      throw new AppError("rule", "This is no loan.")
    }
    if (amount > owedOn(stored, cardId, today)) {
      refuseProblems({ amount: "That is more than the card owes." })
    }
    const paysBill = billPaidBy(stored, typed.after, today)
    const { after, reopens } = answered(
      stored,
      { before: [], after: typed.after, paysBill, oldBills },
      today,
    )
    const changes = [entryChange({ before: null, after })]
    return storeMoney({ commit }, stored, { changes, first, reopens, from }, context)
  }
