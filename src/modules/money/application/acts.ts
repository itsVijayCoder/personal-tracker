import { beforeGiven, type CheckAct, type Settlement } from "@/modules/timeline/domain"
import type { Change } from "@/shared/commit"
import { newId } from "@/shared/id"
import { invariant } from "@/shared/invariant"
import type { Context } from "@/shared/use-case"
import { behaviourOf, type StoredEntry } from "../domain"
import { entryChange, type EntryStep, settlementSteps } from "./after"
import { asRow } from "./cards"
import { factsOf } from "./facts"
import type { MoneyRows, StoredLists } from "./ports"
import { settlementChange } from "./settlements"

type Changes = readonly Change<MoneyRows>[]

/** What one date of an item becomes. What the app took as made for it gives way to that. */
function settled(
  stored: StoredLists,
  {
    itemId,
    date,
    result,
    transactionId = null,
  }: Partial<Settlement> & Omit<Settlement, "transactionId">,
  context: Context,
): Change<MoneyRows>[] {
  const item = stored.items.find(({ id }) => id === itemId)
  invariant(item !== undefined, "a date of an item that is not there")
  const before =
    stored.settlements.find((one) => one.itemId === itemId && one.date === date) ?? null
  const is = { date, result, transactionId }
  const assumed = stored.assumed.find(({ id }) => id === before?.transactionId)
  return [
    settlementChange(stored, item, before, is, context),
    ...(assumed ? [entryChange({ before: assumed, after: null })] : []),
  ]
}

/** What is stored for one answer. What a bill becomes is said apart, as the store follows it. */
function changesFor(stored: StoredLists, act: CheckAct, context: Context): Change<MoneyRows>[] {
  switch (act.do) {
    case "pay": {
      const { entry, settles } = act
      return [
        entryChange({ before: null, after: asRow(entry, null) }),
        ...(settles
          ? settled(stored, { ...settles, result: "paid", transactionId: entry.id }, context)
          : []),
      ]
    }
    case "reopen-date":
      return settled(stored, { ...act, result: "reopened" }, context)
    case "skip-date":
      return settled(stored, { ...act, result: "skipped" }, context)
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

/** What is stored before an entry when a loan gives it. `isAnew` when it was something else before. */
export function beforeEntry(
  stored: StoredLists,
  { step, changes }: { step: EntryStep; changes: Changes },
  context: Context,
): { changes: Changes; isAnew: boolean } {
  const from = stored.accounts.find(({ id }) => id === step.after?.accountId)
  if (!from?.behaviour || !behaviourOf(from.behaviour).addsInterest) {
    return { changes: [], isAnew: false }
  }
  const dates = settlementSteps(changes).flatMap(({ after }) => after ?? [])
  const pays = dates.find(({ transactionId }) => transactionId === step.after?.id) ?? null
  const paidFrom = stored.items.find(({ id }) => id === step.before?.itemId)?.accountId
  const given = { ...step, pays, paidFrom }
  const known = { now: context.now, idFor: newId }
  const { acts, isAnew } = beforeGiven(factsOf(stored, context.today), given, known)
  return { changes: changesOf(stored, acts, context), isAnew }
}

/** What enters a changed entry anew, with what else is stored of it. */
export function enteredIn(
  then: StoredLists,
  { after, pays, changes }: { after: StoredEntry; pays: Settlement | null; changes: Changes },
  context: Context,
): Changes {
  return [
    entryChange({ before: null, after }),
    ...(pays === null ? [] : settled(then, pays, context)),
    ...changes.filter(({ table }) => table !== "settlements" && table !== "transactions"),
  ]
}
