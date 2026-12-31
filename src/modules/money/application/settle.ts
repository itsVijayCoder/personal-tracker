import {
  beforeGiven,
  cappedBy,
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
  paysTheSame,
  type StoredEntry,
} from "../domain"
import { entryChange } from "./after"
import { answered, refuseTwice, toCard } from "./answers"
import { asRow } from "./cards"
import { changesFor } from "./check-balance"
import { factsOf } from "./facts"
import { itemOf } from "./items"
import { accountStates } from "./listed"
import type { MoneyPorts, MoneyReader, MoneyRows, StoredLists } from "./ports"
import { gone, isPersonIn } from "./rows"
import { entryToStore } from "./save-entry"
import { settlementChange, turned } from "./settlements"
import { nothingStored, storeMoney } from "./store"

/** The entry that a date makes by itself, with what is known of the item, as it is stored. */
const entryOfItem = (
  item: Item,
  known: { amount: Paise; date: DateKey; assumed: boolean; now: number },
): StoredEntry => asRow(entryFor(item, { ...known, id: newId() }), null)

/** What a payment really takes, where `assumed` is the one that gives way to it. */
function takenBy(
  payment: Entry,
  { stored, assumed = null }: { stored: StoredLists; assumed?: StoredEntry | null },
  today: DateKey,
): Paise {
  const accounts = accountStates(stored, today)
  const { amount } = cappedBy({ accounts, today }, payment, assumed)
  if (amount === 0) throw new AppError("rule", "Nothing is owed on it any more.")
  return amount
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
  async ({ itemId, date, result, entry: input, fromGoals: from }, context) => {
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
    if (item.since !== null) {
      throw new AppError("rule", "This pays somebody back. Record what was paid as an entry.")
    }
    const nothing = () => nothingStored(stored, [paidBy?.accountId, paidBy?.toAccountId], today)
    const settled = (transactionId: string | null) =>
      settlementChange(stored, item, settlement, { date, result, transactionId }, context)
    const store = (
      changes: readonly Change<MoneyRows>[],
      about: { reopens?: readonly BillInput[]; label?: string } = {},
    ) => storeMoney({ commit }, stored, { changes, from, ...about }, context)

    /** What is stored before it, when a loan gives it. */
    const first = ({ accountId }: Pick<Entry, "accountId">) =>
      beforeGiven(factsOf(stored, today), accountId, { now, idFor: () => newId() }).acts.flatMap(
        (act) => changesFor(stored, act, context),
      )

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
      const about = { amount: item.amount, date: on, assumed: false, now }
      const planned = entryOfItem(itemOf(item), about)
      const row = { ...planned, amount: takenBy(planned, { stored }, today) }
      refuseTwice(stored, { after: row, oldBills }, today)
      return store([...first(row), entryChange({ before: null, after: row }), settled(row.id)])
    }

    const isItsOwn = known !== null && known.row.id === paidBy?.id
    if (paidBy !== null && !isItsOwn && !paidBy.assumed) throw paidAlready()
    const due = input.fills === itemId ? date : undefined
    const typed = entryToStore(stored, known, input, context, { item, due, instead: paidBy })
    if (typed.isStored && isItsOwn) return nothing()
    refuseOther(stored, item, input)
    const opened = isItsOwn ? [] : turned(stored, known, input, context)
    // One that was there already is among what the loan has.
    if (known === null) takenBy(typed.after, { stored, assumed: paidBy }, today)
    const { before } = typed
    const replaced = isItsOwn || paidBy === null ? [] : [paidBy]
    const { after, reopens } = answered(
      stored,
      {
        before: [before, ...replaced].filter((row) => row !== null),
        after: { ...typed.after, itemId, assumed: false },
        ...{ paysBill: input.paysBill, oldBills },
      },
      today,
    )
    return store(
      [
        ...(isItsOwn ? [] : first(after)),
        ...opened,
        entryChange({ before, after }),
        settled(after.id),
        ...replaced.map((row) => entryChange({ before: row, after: null })),
      ],
      { reopens },
    )
  }
