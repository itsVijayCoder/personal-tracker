import { beforeGiven, type CheckAct, type Settlement } from "@/modules/timeline/domain"
import type { Change } from "@/shared/commit"
import { newId } from "@/shared/id"
import { invariant } from "@/shared/invariant"
import type { Context } from "@/shared/use-case"
import { behaviourOf } from "../domain"
import { entryChange, type EntryStep, settlementSteps } from "./after"
import { asRow } from "./cards"
import { factsOf } from "./facts"
import type { MoneyRows, StoredLists } from "./ports"
import { settlementChange } from "./settlements"

/** What one date of an item becomes, with what was known of it. */
function settled(
  stored: StoredLists,
  {
    itemId,
    date,
    result,
    paidBy = null,
  }: Pick<Settlement, "itemId" | "date" | "result"> & { paidBy?: string | null },
  context: Context,
) {
  const item = stored.items.find(({ id }) => id === itemId)
  invariant(item !== undefined, "a date of an item that is not there")
  const before =
    stored.settlements.find((one) => one.itemId === itemId && one.date === date) ?? null
  const change = settlementChange(
    stored,
    item,
    before,
    { date, result, transactionId: paidBy },
    context,
  )
  return { before, change }
}

/** What is stored for one answer. What a bill becomes is said apart, as the store follows it. */
function changesFor(stored: StoredLists, act: CheckAct, context: Context): Change<MoneyRows>[] {
  switch (act.do) {
    case "pay": {
      const { entry, settles } = act
      return [
        entryChange({ before: null, after: asRow(entry, null) }),
        ...(settles
          ? [settled(stored, { ...settles, result: "paid", paidBy: entry.id }, context).change]
          : []),
      ]
    }
    case "reopen-date": {
      const { before, change } = settled(stored, { ...act, result: "reopened" }, context)
      const assumed = stored.assumed.find(({ id }) => id === before?.transactionId)
      return [change, ...(assumed ? [entryChange({ before: assumed, after: null })] : [])]
    }
    case "skip-date":
      return [settled(stored, { ...act, result: "skipped" }, context).change]
    case "reopen-bill":
      return []
    case "keep": {
      const before = stored.cardEntries.find(({ id }) => id === act.entry.id) ?? null
      const entry = before === null ? { ...act.entry, id: newId() } : act.entry
      return [entryChange({ before, after: asRow(entry, before) })]
    }
  }
}

/** What is stored for some answers, one table after the other, as each run of a table is a statement. */
export function changesOf(
  stored: StoredLists,
  acts: readonly CheckAct[],
  context: Context,
): Change<MoneyRows>[] {
  const changes = acts.flatMap((act) => changesFor(stored, act, context))
  const isEntry = ({ table }: Change<MoneyRows>) => table === "transactions"
  return [...changes.filter(isEntry), ...changes.filter((change) => !isEntry(change))]
}

/** What is stored before an entry of some changes, when a loan gives it. */
export function beforeEntry(
  stored: StoredLists,
  { step, changes }: { step: EntryStep; changes: readonly Change<MoneyRows>[] },
  context: Context,
): Change<MoneyRows>[] {
  const from = stored.accounts.find(({ id }) => id === step.after?.accountId)
  if (!from?.behaviour || !behaviourOf(from.behaviour).addsInterest) return []
  const known = { now: context.now, idFor: () => newId() }
  const dates = settlementSteps(changes).flatMap(({ after }) => after ?? [])
  const pays = dates.find(({ transactionId }) => transactionId === step.after?.id) ?? null
  const paid = stored.items.find(({ id }) => id === step.before?.itemId)
  const skips = dates.find(({ itemId, result }) => result === "skipped" && itemId === paid?.id)
  const given = { ...step, pays, skips, paidFrom: paid?.accountId }
  const { acts } = beforeGiven(factsOf(stored, context.today), given, known)
  return changesOf(stored, acts, context)
}
