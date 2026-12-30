import {
  entryFor,
  type Item,
  occurrences,
  type SettleInput,
  type StoredItem,
} from "@/modules/timeline/domain"
import type { Change } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import { AppError } from "@/shared/errors"
import { newId } from "@/shared/id"
import type { Paise } from "@/shared/money"
import type { UseCase } from "@/shared/use-case"
import {
  type BillInput,
  type EntryInput,
  type EntrySaved,
  type Entry,
  loanTakes,
  paysTheSame,
  type StoredEntry,
} from "../domain"
import { entryChange, type EntryStep } from "./after"
import { answered, refuseTwice, toCard } from "./answers"
import { asRow } from "./cards"
import { itemOf } from "./items"
import { accountStates } from "./listed"
import { isPaidPartly, leftFor, paysElse, plansAfter } from "./paying-back"
import type { MoneyPorts, MoneyReader, MoneyRows, StoredLists } from "./ports"
import { gone, isPersonIn } from "./rows"
import { entryToStore } from "./save-entry"
import { paysOther, settlementChange, turned } from "./settlements"
import { nothingStored, storeMoney } from "./store"

/** The entry that a date makes by itself, with what is known of the item, as it is stored. */
export const entryOfItem = (
  item: Item,
  known: { amount: Paise; date: DateKey; assumed: boolean; now: number },
): StoredEntry => asRow(entryFor(item, { ...known, id: newId() }), null)

/**
 * What a payment really takes: of a loan no more than is owed on it, on the day of the payment.
 * `assumed` is the payment that gives way to it, and is not among what the loan has then.
 */
function takenBy(
  payment: Entry,
  { stored, assumed = null }: { stored: StoredLists; assumed?: StoredEntry | null },
  today: DateKey,
): Paise {
  const loan = accountStates(stored, today).find(
    ({ account }) => account.id === payment.toAccountId,
  )
  if (loan?.account.holder !== "me" || loan.account.loan === null) return payment.amount
  const entries = loan.entries.filter(({ id }) => id !== assumed?.id)
  const taken =
    loan.balance >= 0 && assumed === null ? 0 : loanTakes({ ...loan, entries }, payment, today)
  if (taken === 0) throw new AppError("rule", "Nothing is owed on it any more.")
  return taken
}

/** Refuses an entry that cannot be what the item is about. */
function refuseOther(stored: StoredLists, item: StoredItem, entry: EntryInput): void {
  if (entry.kind !== item.entryKind) {
    throw new AppError("rule", "This entry is not of the kind that it pays.")
  }
  if (entry.toAccountId !== item.toAccountId) {
    throw new AppError("rule", "This entry goes to another account than what it pays.")
  }
  if (!paysTheSame({ ...item, kind: item.entryKind }, entry, isPersonIn(stored))) {
    throw new AppError("rule", "This entry comes from somebody else than what it pays.")
  }
}

/** Somebody has recorded the payment. It is changed or deleted as the entry that it is. */
const paidAlready = () =>
  new AppError("conflict", "This was paid already. You will find it under All entries.")

const nothingOpen = () => new AppError("rule", "Nothing is open with them any more.")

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
  async ({ itemId, date, result, entry: input, asExpected, fromGoals: from }, context) => {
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
    /**
     * All of a date is paid by one entry, but one that pays somebody back can be paid in parts. The
     * entry may have paid a part of another one before, and `answered` is one that it ended.
     */
    const paidWith = (steps: readonly EntryStep[], id: string, answered: string | null = null) => [
      ...(item.paysBack === null ? [settled(id)] : []),
      ...plansAfter(stored, steps, context, answered),
    ]
    const store = (
      changes: readonly Change<MoneyRows>[],
      about: { reopens?: readonly BillInput[]; label?: string } = {},
    ) => storeMoney({ commit }, stored, { changes, from, ...about }, context)

    // One that was moved to another day is not paid on its old one any more.
    if (settlement === null || settlement.result === "reopened") {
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
      const left = leftFor(stored, item, { gone: [], settlement }, context)
      // The answer to the same request may have been lost.
      if (left === 0 && isPaidPartly(stored, item)) return nothing()
      if (left === 0) throw nothingOpen()
      const about = { amount: left ?? item.amount, date: on, assumed: false, now }
      const planned = entryOfItem(itemOf(item), about)
      const row = { ...planned, amount: takenBy(planned, { stored }, today) }
      refuseTwice(stored, { after: row, oldBills }, today)
      const step = { before: null, after: row }
      return store([entryChange(step), ...paidWith([step], row.id)])
    }

    const isItsOwn = known !== null && known.row.id === paidBy?.id
    const typed = entryToStore(stored, known, input, context, item)
    const isPartOfIt = item.paysBack !== null && known?.row.itemId === itemId
    if (typed.isStored && (isItsOwn || isPartOfIt)) return nothing()
    const paidPart = known?.settlement === null && known.row.itemId !== null ? known.row : null
    // A part of something else goes on paying that, unless it goes elsewhere now.
    if (
      paidPart &&
      paidPart.itemId !== itemId &&
      paysTheSame(paidPart, typed.after, isPersonIn(stored))
    ) {
      throw paysOther()
    }
    refuseOther(stored, item, input)
    const opened = isItsOwn ? [] : turned(stored, known, input, context)
    const ended = opened.length > 0 ? (known?.settlement?.itemId ?? null) : null
    if (paidBy !== null && !isItsOwn && !paidBy.assumed) {
      throw paidAlready()
    }
    const replacedRows = [isItsOwn ? null : paidBy, known?.row ?? null].filter(
      (row) => row !== null,
    )
    const left = leftFor(stored, item, { gone: replacedRows, settlement }, context)
    // One that takes the place of an assumed payment pays what that did.
    if (left === 0 && paidBy === null) throw nothingOpen()
    // One that was there already is among what the loan has.
    if (known === null) {
      const asked = takenBy(typed.after, { stored, assumed: paidBy }, today)
      const taken = paidBy === null ? Math.min(asked, left ?? asked) : asked
      if (asExpected && taken < input.amount) {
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
    const step = { before, after }
    return store(
      [
        ...opened,
        entryChange(step),
        ...paidWith([...replaced, step], after.id, ended),
        ...replaced.map(entryChange),
        ...paysElse(stored, { notFor: input.notFor, gone: replacedRows }, context),
      ],
      { reopens },
    )
  }
