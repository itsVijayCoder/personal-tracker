import {
  beforeGiven,
  type CheckAct,
  isLoanPayment,
  type ItemState,
  type MoneySnapshot,
  type Settlement,
  type StoredItem,
  type StoredSettlement,
} from "@/modules/timeline/domain"
import type { Change } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import { newId } from "@/shared/id"
import { invariant } from "@/shared/invariant"
import type { Context } from "@/shared/use-case"
import { behaviourOf } from "../domain"
import { entryChange, type EntryStep, entrySteps, settlementSteps } from "./after"
import { asRow } from "./cards"
import { factsOf } from "./facts"
import { stateOf } from "./items"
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

/** An item with some of its dates that were settled, however long ago that was. */
function stateWith(
  stored: StoredLists,
  row: StoredItem,
  { old, today }: { old: readonly StoredSettlement[]; today: DateKey },
): ItemState {
  const state = stateOf(stored, row, today)
  const own = old.filter(({ itemId }) => itemId === row.id)
  const rest = state.settlements.filter(({ id }) => !own.some((one) => one.id === id))
  return { ...state, settlements: [...rest, ...own] }
}

/**
 * The facts with some dates that were settled. They leave out one that is over for long, and an item
 * that is over since then, but both are back once the date is open again.
 */
function factsWith(
  stored: StoredLists,
  old: readonly StoredSettlement[],
  today: DateKey,
): MoneySnapshot {
  const facts = factsOf(stored, today)
  const isOld = (id: string) => old.some(({ itemId }) => itemId === id)
  const items = stored.items
    .filter(({ id, status }) => status === "active" && isOld(id))
    .map((row) => stateWith(stored, row, { old, today }))
  return { ...facts, items: [...facts.items.filter(({ item }) => !isOld(item.id)), ...items] }
}

/** The rows with those that an answer is about and that the lists leave out, as they are old. */
function withOld(
  lists: StoredLists,
  old: readonly StoredSettlement[],
  steps: readonly EntryStep[],
): StoredLists {
  const assumed = steps.flatMap(({ before }) => (before?.assumed && before.itemId ? [before] : []))
  const without = <Row extends { id: string }>(rows: readonly Row[], some: readonly Row[]) =>
    rows.filter(({ id }) => !some.some((one) => one.id === id))
  return {
    ...lists,
    settlements: [...without(lists.settlements, old), ...old],
    assumed: [...without(lists.assumed, assumed), ...assumed],
  }
}

export interface GivenStep {
  step: EntryStep
  changes: readonly Change<MoneyRows>[]
  /** What the entry has paid, when no change is about that. */
  paid: StoredSettlement | null
}

/** What is stored before an entry of some changes, when a loan gives it. */
export function beforeEntry(
  lists: StoredLists,
  { step, changes, paid: kept }: GivenStep,
  context: Context,
): Change<MoneyRows>[] {
  const from = lists.accounts.find(({ id }) => id === step.after?.accountId)
  if (!from?.behaviour || !behaviourOf(from.behaviour).addsInterest) return []
  const known = { now: context.now, idFor: () => newId() }
  const about = settlementSteps(changes)
  const dates = about.flatMap(({ after }) => after ?? [])
  const own = about.flatMap(({ before }) => before ?? [])
  const old = [...own, ...(kept && !own.some(({ id }) => id === kept.id) ? [kept] : [])]
  const stored = withOld(lists, old, entrySteps(changes))
  const pays = dates.find(({ transactionId }) => transactionId === step.after?.id) ?? null
  const paid = stored.items.find(({ id }) => id === step.before?.itemId)
  const skips = dates.find(({ itemId, result }) => result === "skipped" && itemId === paid?.id)
  // The payment of a loan that has ended goes on once a date of it is open again.
  const isBack = paid?.status === "ended" && isLoanPayment(paid) && skips === undefined
  const { today } = context
  const back = isBack ? stateWith(stored, paid, { old, today }) : undefined
  const given = { ...step, pays, skips, back, paidFrom: paid?.accountId }
  const { acts } = beforeGiven(factsWith(stored, old, today), given, known)
  return changesOf(stored, acts, context)
}
