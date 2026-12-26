import type { Change, Stored } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import {
  type BillAnswer,
  entryFrom,
  type EntryInput,
  entryProblems,
  type EntrySaved,
  isStoredAs,
  type StoredEntry,
} from "../domain"
import { teach } from "./learned-words"
import { entryOf, toLists } from "./listed"
import type { KnownEntry, MoneyPorts, MoneyReader, MoneyRows, StoredLists } from "./ports"
import { gone, newRow, refuseProblems, rowToSave, seen } from "./rows"
import { letGo } from "./settlements"
import { nothingStored, storeEntries } from "./store-entries"

type Ports = Pick<MoneyPorts, "commit"> & { money: Pick<MoneyReader, "listsAndEntry"> }

/**
 * The row for what a form sends about an entry that is there, or a new one. Null when it is stored
 * just like that, as the answer to the same request was lost.
 */
export function entryToStore(
  stored: StoredLists,
  known: KnownEntry | null,
  input: EntryInput,
  { today, now }: { today: EntryInput["date"]; now: number },
): { before: StoredEntry | null; after: StoredEntry } | null {
  if (known !== null && isStoredAs(entryOf(known.row), input)) return null
  const { before, isRepeated } = rowToSave(known === null ? [] : [known.row], input)
  if (isRepeated) {
    throw new AppError(
      "conflict",
      "This was saved already, and was changed since. You will find it under All entries.",
    )
  }
  refuseProblems(entryProblems(input, toLists(stored, today), { before, today }))
  const after: StoredEntry = {
    ...(before ?? { ...newRow(), clientId: null }),
    ...entryFrom(input, before, {
      now,
      checkOf: (id) => stored.checks.find(({ accountId }) => accountId === id),
    }),
  }
  return { before, after }
}

export const entryChange = ({
  before,
  after,
}: {
  before: StoredEntry | null
  after: StoredEntry
}): Change<MoneyRows> =>
  before === null
    ? { op: "insert", table: "transactions", row: after }
    : { op: "update", table: "transactions", before, after }

/**
 * Adds an entry, or changes one in any way, also from one kind to another. One that paid a bill
 * goes on paying it, unless it is of another kind now: then somebody says what becomes of the bill.
 */
export const makeSaveEntry =
  ({ money, commit }: Ports): UseCase<EntryInput, EntrySaved> =>
  async (input, context) => {
    const { today } = context
    const { stored, entry: known, paidBills } = await money.listsAndEntry(today, input.id)
    const step = entryToStore(stored, known, input, context)
    if (step === null) return nothingStored(stored, [known?.row ?? null], today)

    const isOther = step.before !== null && step.before.kind !== step.after.kind
    const opened = isOther ? letGo(stored, known, input.bill, context) : []
    const after = opened.length > 0 ? { ...step.after, itemId: null } : step.after
    const changes = [
      ...opened,
      entryChange({ before: step.before, after }),
      ...teach(stored, step.before, after),
    ]
    return storeEntries(
      { commit },
      stored,
      { steps: [{ ...step, after }], paidBills, changes },
      context,
    )
  }

/** Deletes an entry. Undo brings it back. If it paid a bill, somebody says what becomes of that. */
export const makeRemoveEntry =
  ({
    money,
    commit,
  }: Ports): UseCase<
    Pick<Stored, "id" | "version"> & { bill?: BillAnswer | undefined },
    EntrySaved
  > =>
  async ({ bill, ...given }, context) => {
    const { stored, entry: known, paidBills } = await money.listsAndEntry(context.today, given.id)
    if (known === null) throw gone()
    const before = seen([known.row], given)
    const changes: Change<MoneyRows>[] = [
      ...letGo(stored, known, bill, context),
      { op: "delete", table: "transactions", before },
    ]
    return storeEntries(
      { commit },
      stored,
      { steps: [{ before, after: null }], paidBills, changes },
      context,
    )
  }
