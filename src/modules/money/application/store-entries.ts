import type { Change } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import type { Context } from "@/shared/use-case"
import { assumedLess, type EntrySaved, type StoredAccount, type StoredEntry } from "../domain"
import { entryChange, type EntryStep, statesAfter } from "./after"
import { stepsFor } from "./assumed-payments"
import { billChanges, type BillsTouched } from "./bill-changes"
import { reopen } from "./close-account"
import { billsIn } from "./facts"
import { accountStates, entryOf } from "./listed"
import type { MoneyPorts, MoneyRows, StoredLists } from "./ports"

/** What the accounts of some entries hold once the steps are stored. */
function balancesAfter(
  stored: StoredLists,
  entries: readonly (StoredEntry | null)[],
  steps: readonly EntryStep[],
  today: DateKey,
): EntrySaved["balances"] {
  const ids = entries.flatMap((entry) => (entry ? [entry.accountId, entry.toAccountId] : []))
  const touched = accountStates(stored, today).filter(({ account }) => ids.includes(account.id))
  return statesAfter(touched, steps, today).map(({ account, balance }) => ({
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

/** What the steps take from payments that were assumed for the bills of cards. */
function lessAssumed(
  stored: StoredLists,
  steps: readonly EntryStep[],
  today: DateKey,
): readonly EntryStep[] {
  const assumed = stored.cardEntries.filter((entry) => entry.assumed)
  if (assumed.length === 0) return []
  const change = {
    steps: steps.map(({ before, after }) => ({
      before: before && entryOf(before),
      after: after && entryOf(after),
    })),
    today,
  }
  const bills = billsIn(stored, accountStates(stored, today), today)
  return stepsFor(assumed, assumedLess(bills, assumed.map(entryOf), change))
}

interface Entries extends BillsTouched {
  changes: readonly Change<MoneyRows>[]
  /** What it is called when no entry says so. */
  label?: string
}

const takesEntry = ({ op, table }: Change<MoneyRows>) => op === "delete" && table === "transactions"

/**
 * Stores changes of entries with what they do to the bills of cards, and opens a closed account
 * that is no longer at zero with them. What was assumed for a bill follows it.
 */
export async function storeEntries(
  { commit }: Pick<MoneyPorts, "commit">,
  stored: StoredLists,
  { changes: own, label = "Entry", ...touched }: Entries,
  context: Context,
): Promise<EntrySaved> {
  const { today } = context
  const less = lessAssumed(stored, touched.steps, today)
  const steps = [...touched.steps, ...less]
  const all = [...own, ...less.map(entryChange)]
  const entries = steps.flatMap(({ before, after }) => [before, after])
  const balances = balancesAfter(stored, entries, steps, today)
  const isLeftOver = ({ id, closedAt }: StoredAccount) =>
    closedAt !== null &&
    balances.some(({ accountId, balance }) => accountId === id && balance !== 0)
  const reopened = stored.accounts.filter(isLeftOver)
  const changes = [
    ...all.filter((change) => !takesEntry(change)),
    ...billChanges(stored, { ...touched, steps }, today),
    // Nothing points to it any more by then.
    ...all.filter(takesEntry),
    ...reopened.flatMap((row) => reopen(stored, row, today)),
  ]
  const last = touched.steps.at(-1)
  const entry = last?.after ?? last?.before
  const about = { label: entry ? labelOf(stored, entry) : label, undo: true }
  const { changeId } = await commit.commit(changes, about, context)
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
