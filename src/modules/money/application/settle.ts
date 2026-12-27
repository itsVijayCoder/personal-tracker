import {
  type Item,
  occurrences,
  type SettleInput,
  type StoredItem,
} from "@/modules/timeline/domain"
import type { Change } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import { AppError } from "@/shared/errors"
import { invariant } from "@/shared/invariant"
import type { Paise } from "@/shared/money"
import type { UseCase } from "@/shared/use-case"
import { type EntryInput, type EntrySaved, loanPayment, type StoredEntry } from "../domain"
import { besideAssumed, entryChange, type EntryStep } from "./after"
import { refuseTwice } from "./doubts"
import { itemOf } from "./items"
import { accountStates } from "./listed"
import type { MoneyPorts, MoneyReader, MoneyRows, StoredLists } from "./ports"
import { gone, newEntry } from "./rows"
import { entryToStore } from "./save-entry"
import { settlementChange, turned } from "./settlements"
import { nothingStored, storeEntries } from "./store-entries"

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

/** What a date of an item takes today: the last payment of a loan is no more than what is owed. */
function amountNow(stored: StoredLists, item: StoredItem, today: DateKey): Paise {
  const target = accountStates(stored, today).find(({ account }) => account.id === item.toAccountId)
  if (target?.account.holder !== "me" || target.account.loan === null) return item.amount
  const amount = loanPayment(target.balance, item.amount)
  if (amount === 0) throw new AppError("rule", "Nothing is owed on it any more.")
  return amount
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
  async ({ itemId, date, result, entry: input }, context) => {
    const { today, now } = context
    const about = await money.listsAndDate(today, { itemId, date }, input?.id ?? null)
    const { stored, entry: known, settlement, paidBy, paidBills } = about
    const item = stored.items.find(({ id }) => id === itemId)
    if (item === undefined) throw gone()
    const nothing = () => nothingStored(stored, [paidBy], today)
    const settled = (transactionId: string | null) =>
      settlementChange(stored, item, settlement, { date, result, transactionId }, context)
    const store = (steps: readonly EntryStep[], changes: readonly Change<MoneyRows>[]) =>
      storeEntries({ commit }, stored, { steps, changes, paidBills, label: item.name }, context)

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
      if (paidBy === null) return store([], [settled(null)])
      if (!paidBy.assumed) throw paidAlready()
      const step = { before: paidBy, after: null }
      return store([step], [settled(null), entryChange(step)])
    }

    if (input === undefined) {
      if (paidBy !== null) return nothing()
      const on = date < today ? date : today
      const amount = amountNow(stored, item, today)
      const made = entryOfItem(itemOf(item), { amount, date: on, assumed: false, now })
      const row = besideAssumed(stored, { before: null, after: made }, today)
      refuseTwice(stored, { before: null, after: row }, today)
      return store(
        [{ before: null, after: row }],
        [entryChange({ before: null, after: row }), settled(row.id)],
      )
    }

    const isItsOwn = known !== null && known.row.id === paidBy?.id
    const step = entryToStore(stored, known, input, context, item)
    if (step === null && isItsOwn) return nothing()
    refuseOther(item, input)
    const opened = isItsOwn ? [] : turned(stored, known, input, context)
    if (paidBy !== null && !isItsOwn && !paidBy.assumed) {
      throw paidAlready()
    }
    const before = step?.before ?? known?.row ?? null
    const written = step?.after ?? known?.row
    invariant(written !== undefined, "an entry that is neither new nor there")
    const paid = { before, after: { ...written, itemId, assumed: false } }
    const after = besideAssumed(stored, paid, today)
    if (!isItsOwn) refuseTwice(stored, { before, after }, today)
    const replaced = isItsOwn || paidBy === null ? [] : [{ before: paidBy, after: null }]
    return store(
      [...replaced, { before, after }],
      [...opened, entryChange({ before, after }), settled(after.id), ...replaced.map(entryChange)],
    )
  }
