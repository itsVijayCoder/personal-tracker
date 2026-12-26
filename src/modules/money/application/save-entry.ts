import { accountsAfter } from "@/modules/timeline/domain"
import type { Change, Stored } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import { AppError } from "@/shared/errors"
import type { Context, UseCase } from "@/shared/use-case"
import {
  entryFrom,
  type EntryInput,
  entryProblems,
  type EntrySaved,
  isStoredAs,
  type StoredAccount,
  type StoredEntry,
} from "../domain"
import { reopen } from "./close-account"
import { teach } from "./learned-words"
import { accountStates, entryOf, toLists } from "./listed"
import type { MoneyPorts, MoneyReader, MoneyRows, StoredLists } from "./ports"
import { gone, newRow, refuseProblems, rowToSave, seen } from "./rows"

type Ports = Pick<MoneyPorts, "commit"> & { money: Pick<MoneyReader, "listsAndEntry"> }

interface EntryStep {
  before: StoredEntry | null
  after: StoredEntry | null
}

/** What the accounts of some entries hold once a change is stored. */
function balancesAfter(
  stored: StoredLists,
  entries: readonly (StoredEntry | null)[],
  { before, after }: EntryStep,
  today: DateKey,
): EntrySaved["balances"] {
  const ids = entries.flatMap((entry) => (entry ? [entry.accountId, entry.toAccountId] : []))
  const touched = accountStates(stored, today).filter(({ account }) => ids.includes(account.id))
  const change = {
    ...(before !== null && { before: entryOf(before) }),
    ...(after !== null && { after: entryOf(after) }),
  }
  return accountsAfter(touched, change, today).map(({ account, balance }) => ({
    accountId: account.id,
    balance,
  }))
}

/** What an entry is called in the list of what was done last. */
function labelOf({ accounts, categories }: StoredLists, entry: StoredEntry): string {
  const nameOf = (rows: readonly { id: string; name: string }[], id: string | null) =>
    rows.find((row) => row.id === id)?.name
  return nameOf(categories, entry.categoryId) ?? nameOf(accounts, entry.toAccountId) ?? "Entry"
}

/** Stores the change of an entry, and opens a closed account that is no longer at zero with it. */
async function store(
  { commit }: Pick<Ports, "commit">,
  stored: StoredLists,
  { step, changes: own }: { step: EntryStep; changes: Change<MoneyRows>[] },
  context: Context,
): Promise<EntrySaved> {
  const balances = balancesAfter(stored, [step.before, step.after], step, context.today)
  const isLeftOver = ({ id, closedAt }: StoredAccount) =>
    closedAt !== null &&
    balances.some(({ accountId, balance }) => accountId === id && balance !== 0)
  const reopened = stored.accounts.filter(isLeftOver)
  const changes = [...own, ...reopened.flatMap((row) => reopen(stored, row, context.today))]
  const entry = step.after ?? step.before
  const label = entry === null ? "Entry" : labelOf(stored, entry)
  const { changeId } = await commit.commit(changes, { label, undo: true }, context)
  return { changeId, balances, reopened: reopened.map(({ name }) => name) }
}

/** Adds an entry, or changes one in any way, also from one kind to another. */
export const makeSaveEntry =
  ({ money, commit }: Ports): UseCase<EntryInput, EntrySaved> =>
  async (input, context) => {
    const { today, now } = context
    const { stored, entry } = await money.listsAndEntry(today, input.id)
    // Also when it comes a second time, because the answer to the first was lost.
    if (entry !== null && isStoredAs(entryOf(entry), input)) {
      const balances = balancesAfter(stored, [entry], { before: null, after: null }, today)
      return { changeId: null, balances, reopened: [] }
    }
    const { before, isRepeated } = rowToSave(entry === null ? [] : [entry], input)
    if (isRepeated) {
      throw new AppError(
        "conflict",
        "This was saved already, and was changed since. You will find it under All entries.",
      )
    }
    refuseProblems(entryProblems(input, toLists(stored, today), { before, today }))

    const row: StoredEntry = {
      ...(before ?? { ...newRow(), clientId: null }),
      ...entryFrom(input, before, {
        now,
        checkOf: (id) => stored.checks.find(({ accountId }) => accountId === id),
      }),
    }
    const change: Change<MoneyRows> =
      before === null
        ? { op: "insert", table: "transactions", row }
        : { op: "update", table: "transactions", before, after: row }
    return store(
      { commit },
      stored,
      { step: { before, after: row }, changes: [change, ...teach(stored, before, row)] },
      context,
    )
  }

/** Deletes an entry. Undo brings it back. */
export const makeRemoveEntry =
  ({ money, commit }: Ports): UseCase<Pick<Stored, "id" | "version">, EntrySaved> =>
  async (given, context) => {
    const { stored, entry } = await money.listsAndEntry(context.today, given.id)
    if (entry === null) throw gone()
    const before = seen([entry], given)
    const change = { op: "delete", table: "transactions", before } as const
    return store({ commit }, stored, { step: { before, after: null }, changes: [change] }, context)
  }
