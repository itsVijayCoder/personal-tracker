import { accountsAfter } from "@/modules/timeline/domain"
import type { Change } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import type { Context } from "@/shared/use-case"
import type { EntrySaved, StoredAccount, StoredEntry } from "../domain"
import { reopen } from "./close-account"
import { accountStates, entryOf } from "./listed"
import type { MoneyPorts, MoneyRows, StoredLists } from "./ports"

/** An entry before and after a change. Null where there is none. */
export interface EntryStep {
  before: StoredEntry | null
  after: StoredEntry | null
}

/** What the accounts of some entries hold once the steps are stored. */
function balancesAfter(
  stored: StoredLists,
  entries: readonly (StoredEntry | null)[],
  steps: readonly EntryStep[],
  today: DateKey,
): EntrySaved["balances"] {
  const ids = entries.flatMap((entry) => (entry ? [entry.accountId, entry.toAccountId] : []))
  const touched = accountStates(stored, today).filter(({ account }) => ids.includes(account.id))
  const after = steps.reduce<readonly (typeof touched)[number][]>(
    (accounts, step) =>
      accountsAfter(
        accounts,
        {
          ...(step.before !== null && { before: entryOf(step.before) }),
          ...(step.after !== null && { after: entryOf(step.after) }),
        },
        today,
      ),
    touched,
  )
  return after.map(({ account, balance }) => ({ accountId: account.id, balance }))
}

/** What an entry is called in the list of what was done last. */
function labelOf({ accounts, categories }: StoredLists, entry: StoredEntry): string {
  const nameOf = (rows: readonly { id: string; name: string }[], id: string | null) =>
    rows.find((row) => row.id === id)?.name
  return nameOf(categories, entry.categoryId) ?? nameOf(accounts, entry.toAccountId) ?? "Entry"
}

/** Stores changes of entries, and opens a closed account that is no longer at zero with them. */
export async function storeEntries(
  { commit }: Pick<MoneyPorts, "commit">,
  stored: StoredLists,
  { steps, changes: own }: { steps: readonly EntryStep[]; changes: readonly Change<MoneyRows>[] },
  context: Context,
): Promise<EntrySaved> {
  const entries = steps.flatMap(({ before, after }) => [before, after])
  const balances = balancesAfter(stored, entries, steps, context.today)
  const isLeftOver = ({ id, closedAt }: StoredAccount) =>
    closedAt !== null &&
    balances.some(({ accountId, balance }) => accountId === id && balance !== 0)
  const reopened = stored.accounts.filter(isLeftOver)
  const changes = [...own, ...reopened.flatMap((row) => reopen(stored, row, context.today))]
  const last = steps.at(-1)
  const entry = last?.after ?? last?.before
  const label = entry ? labelOf(stored, entry) : "Entry"
  const { changeId } = await commit.commit(changes, { label, undo: true }, context)
  return { changeId, balances, reopened: reopened.map(({ name }) => name) }
}

/** The answer when everything was there already. */
export const nothingStored = (
  stored: StoredLists,
  entries: readonly (StoredEntry | null)[],
  today: DateKey,
): EntrySaved => ({
  changeId: null,
  balances: balancesAfter(stored, entries, [], today),
  reopened: [],
})
