import {
  type Item,
  occurrences,
  type SettleInput,
  type StoredItem,
} from "@/modules/timeline/domain"
import type { Change } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import { AppError } from "@/shared/errors"
import type { Paise } from "@/shared/money"
import type { UseCase } from "@/shared/use-case"
import {
  type BillInput,
  type EntryInput,
  type EntrySaved,
  loanPayment,
  type StoredEntry,
} from "../domain"
import { entryChange, type EntryStep } from "./after"
import { answered, refuseTwice, toCard } from "./answers"
import { itemOf } from "./items"
import { accountStates } from "./listed"
import type { MoneyPorts, MoneyReader, MoneyRows, StoredLists } from "./ports"
import { gone, newEntry } from "./rows"
import { entryToStore } from "./save-entry"
import { settlementChange, turned } from "./settlements"
import { nothingStored, storeMoney } from "./store"

/** The entry that a date makes by itself, with what is known of the item. */
export const entryOfItem = (
  { id: itemId, entryKind: kind, accountId, toAccountId, categoryId, name: note }: Item,
  known: { amount: Paise; date: DateKey; assumed: boolean; now: number },
): StoredEntry => {
  const { amount, date, assumed, now: enteredAt } = known
  return newEntry({
    ...{ kind, accountId, toAccountId, amount, date, enteredAt, note, categoryId, itemId, assumed },
  })
}

/**
 * The most that a date of an item takes today, of an amount: the last payment of a loan is no more
 * than what is owed. `assumed` is the payment that gives way, so the loan owes that much more.
 */
function mostOf(
  amount: Paise,
  { stored, item, assumed }: { stored: StoredLists; item: StoredItem; assumed?: Paise },
  today: DateKey,
): Paise {
  const target = accountStates(stored, today).find(({ account }) => account.id === item.toAccountId)
  if (target?.account.holder !== "me" || target.account.loan === null) return amount
  const most = loanPayment(target.balance - (assumed ?? 0), amount)
  if (most === 0) throw new AppError("rule", "Nothing is owed on it any more.")
  return most
}

/** Refuses an entry that cannot be what the item is about. */
function refuseOther(item: StoredItem, entry: EntryInput): void {
  if (entry.kind !== item.entryKind) {
    throw new AppError("rule", "This entry is not of the kind that it pays.")
  }
  if (entry.toAccountId !== item.toAccountId) {
    throw new AppError("rule", "This entry goes to another account than what it pays.")
  }
}

/** Somebody has recorded the payment. It is changed or deleted as the entry that it is. */
const paidAlready = () =>
  new AppError("conflict", "This was paid already. You will find it under All entries.")

/**
 * Settles one date of an item: paid, with the entry for it, skipped, or not yet. A payment that
 * was only assumed gives way to the real one, and to both other answers. The entry and what is said
 * about the date are stored together, so Undo takes back both.
 */
export const makeSettle =
  ({
    money,
    commit,
  }: Pick<MoneyPorts, "commit"> & {
    money: Pick<MoneyReader, "listsAndDate">
  }): UseCase<SettleInput, EntrySaved> =>
  async ({ itemId, date, result, entry: input, asExpected }, context) => {
    const { today, now } = context
    const {
      stored,
      entry: known,
      settlement,
      paidBy,
      oldBills,
    } = await money.listsAndDate(
      today,
      { itemId, date },
      input?.id ?? null,
      input ? toCard(input) : null,
    )
    const item = stored.items.find(({ id }) => id === itemId)
    if (item === undefined) throw gone()
    const nothing = () => nothingStored(stored, [paidBy?.accountId, paidBy?.toAccountId], today)
    const settled = (transactionId: string | null) =>
      settlementChange(stored, item, settlement, { date, result, transactionId }, context)
    const store = (
      changes: readonly Change<MoneyRows>[],
      about: { reopens?: readonly BillInput[]; label?: string } = {},
    ) => storeMoney({ commit }, stored, { changes, ...about }, context)

    if (settlement === null) {
      const isOpen = item.status === "active" && occurrences(itemOf(item), date, date).length > 0
      if (!isOpen) throw new AppError("rule", "It does not happen on this day.")
    }
    if (settlement?.result === "skipped" && result !== "skipped") {
      throw new AppError("rule", "This one was skipped, so it does not come back.")
    }

    if (result !== "paid") {
      const isSaid = settlement?.result === result
      // It is open anyway, and time does nothing about it before its day.
      if (isSaid || (settlement === null && result === "reopened" && date > today)) return nothing()
      if (paidBy === null) return store([settled(null)], { label: item.name })
      if (!paidBy.assumed) throw paidAlready()
      return store([settled(null), entryChange({ before: paidBy, after: null })])
    }

    if (input === undefined) {
      if (paidBy !== null) return nothing()
      const on = date < today ? date : today
      const amount = mostOf(item.amount, { stored, item }, today)
      const row = entryOfItem(itemOf(item), { amount, date: on, assumed: false, now })
      refuseTwice(stored, { after: row, oldBills }, today)
      return store([entryChange({ before: null, after: row }), settled(row.id)])
    }

    const isItsOwn = known !== null && known.row.id === paidBy?.id
    const typed = entryToStore(stored, known, input, context, item)
    if (typed.isStored && isItsOwn) return nothing()
    refuseOther(item, input)
    const opened = isItsOwn ? [] : turned(stored, known, input, context)
    if (paidBy !== null && !isItsOwn && !paidBy.assumed) {
      throw paidAlready()
    }
    // One that was there already is among what the loan has.
    if (known === null) {
      const assumed = paidBy?.amount ?? 0
      const most = mostOf(input.amount, { stored, item, assumed }, today)
      if (asExpected && most < input.amount) {
        const words = "Less is owed on it now. Look at the amount and save it again."
        throw new AppError("conflict", words)
      }
    }
    const { before } = typed
    const replaced: EntryStep[] =
      isItsOwn || paidBy === null ? [] : [{ before: paidBy, after: null }]
    const { after, reopens } = answered(
      stored,
      {
        before: [before, ...replaced.map((step) => step.before)].filter((row) => row !== null),
        after: { ...typed.after, itemId, assumed: false },
        ...{ paysBill: input.paysBill, oldBills },
      },
      today,
    )
    return store(
      [...opened, entryChange({ before, after }), settled(after.id), ...replaced.map(entryChange)],
      { reopens },
    )
  }
