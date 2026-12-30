import {
  asItStood,
  dayOfPlan,
  leftToPayBack,
  paidOff,
  paidOfPlan,
  type PayingBack,
  paysBackIn,
  type StoredItem,
  type StoredSettlement,
} from "@/modules/timeline/domain"
import type { Change } from "@/shared/commit"
import { addDays } from "@/shared/date"
import { invariant } from "@/shared/invariant"
import type { Paise } from "@/shared/money"
import type { Context } from "@/shared/use-case"
import type { StoredEntry } from "../domain"
import { entryChange, type EntryStep, storedAfter } from "./after"
import { factsOf } from "./facts"
import { stateOf } from "./items"
import type { MoneyRows, StoredLists } from "./ports"
import { settlementChange } from "./settlements"

type Changes = Change<MoneyRows>[]

const rowIn = ({ items }: StoredLists, id: string) => {
  const row = items.find((one) => one.id === id)
  invariant(row !== undefined, "something planned that is not stored")
  return row
}

/** Whether an entry points to it, as to what it paid a part of. */
export const isPaidPartly = ({ parts }: StoredLists, { id }: StoredItem): boolean =>
  parts.some(({ itemId }) => itemId === id)

type Gone = readonly StoredEntry[]
const without = (gone: Gone): Changes => gone.map((before) => entryChange({ before, after: null }))

/** Nothing of it is due any more, also not on the days that are over. */
export function endWholly(
  stored: StoredLists,
  { item: { id }, waiting, next }: Pick<PayingBack, "waiting" | "next"> & { item: { id: string } },
  context: Context,
): Changes {
  const row = rowIn(stored, id)
  const known = stored.settlements.filter(({ itemId }) => itemId === id)
  const skipped = waiting.map((date) => {
    const before = known.find((one) => one.date === date) ?? null
    const settled = { date, result: "skipped", transactionId: null } as const
    return settlementChange(stored, row, before, settled, context)
  })
  if (next === null) return skipped
  // One that has no past at all is deleted, as when somebody ends it by hand.
  const hasPast =
    isPaidPartly(stored, row) ||
    known.length > 0 ||
    waiting.length > 0 ||
    row.startsOn <= context.today
  return [
    ...skipped,
    hasPast
      ? { op: "update", table: "items", before: row, after: { ...row, endsOn: addDays(next, -1) } }
      : { op: "delete", table: "items", before: row },
  ]
}

/** What pays somebody back and has nothing left to pay ends, before its account is closed. */
export const endPaidOff = (stored: StoredLists, accountId: string, context: Context): Changes =>
  paidOff(factsOf(stored, context.today))
    .filter(({ item }) => item.accountId === accountId || item.toAccountId === accountId)
    .flatMap((one) => endWholly(stored, one, context))

/**
 * A payment that somebody says is something else pays nobody back, so what was planned goes on as it
 * stood without it. `gone` is that payment as it was before.
 */
export function paysElse(
  stored: StoredLists,
  { notFor = [], gone = [] }: { notFor?: readonly string[] | undefined; gone?: Gone },
  { today }: Pick<Context, "today">,
): Changes {
  const isPlan = ({ id, paysBack }: StoredItem) => paysBack !== null && notFor.includes(id)
  if (!stored.items.some(isPlan)) return []
  const facts = factsOf(storedAfter(stored, without(gone), today), today)
  return Array.from(asItStood(facts, { today, notFor }), ([id, { plan }]) => {
    const before = rowIn(stored, id)
    const after = { ...before, amount: plan?.amount ?? before.amount, paysBack: 0 }
    return { op: "update", table: "items", before, after }
  })
}

/**
 * What a date of an item is still to pay back, as if these entries were not there, and nothing was
 * said of that date. Null when it pays nobody back.
 */
export function leftFor(
  stored: StoredLists,
  item: StoredItem,
  { gone, settlement }: { gone: Gone; settlement: StoredSettlement | null },
  { today }: Pick<Context, "today">,
): Paise | null {
  if (item.paysBack === null) return null
  const changes = without(gone)
  if (settlement !== null) {
    const after = { ...settlement, result: "reopened", transactionId: null } as const
    changes.push({ op: "update", table: "settlements", before: settlement, after })
  }
  return leftToPayBack(factsOf(storedAfter(stored, changes, today), today), item.id)
}

/**
 * What is said of the days of what pays somebody back, once entries that pay a part of it come, change
 * or go. Nothing for any other item, or for `answered`, of which somebody has said it already.
 */
export function plansAfter(
  stored: StoredLists,
  steps: readonly EntryStep[],
  context: Context,
  answered: string | null = null,
): Changes {
  const { today } = context
  const ids = new Set(
    steps
      .flatMap(({ before, after }) => [before?.itemId, after?.itemId])
      .filter((id) => id != null),
  )
  const series = new Set(
    stored.items.flatMap((one) => (one.paysBack !== null && ids.has(one.id) ? one.seriesId : [])),
  )
  if (series.size === 0) return []
  const then = storedAfter(stored, steps.map(entryChange), today)
  const isPerson = (id: string) =>
    stored.accounts.some((one) => one.id === id && one.holder === "person")
  const payerOf = (seriesId: string) =>
    steps
      .flatMap(({ after }) => (after !== null && after.date <= today ? [after] : []))
      .filter(({ itemId }) =>
        stored.items.some((one) => one.id === itemId && one.seriesId === seriesId),
      )
      .at(-1) ?? null
  return stored.items
    .filter(({ seriesId, paysBack }) => paysBack !== null && series.has(seriesId))
    .filter(({ id }) => id !== answered)
    .flatMap((row) => {
      const [was, now] = [stateOf(stored, row, today), stateOf(then, row, today)]
      const said = dayOfPlan({ was, now, by: payerOf(row.seriesId) }, isPerson)
      if (said === null) return []
      const { date, result, transactionId } = said
      const known = stored.settlements.find((one) => one.itemId === row.id && one.date === date)
      return [
        settlementChange(stored, row, known ?? null, { date, result, transactionId }, context),
      ]
    })
}

/** What a form plans with a person: all of what was planned before, unless that was changed. */
export function planBack<
  Plan extends Pick<StoredItem, "entryKind" | "accountId" | "toAccountId" | "amount" | "rule">,
>(
  stored: StoredLists,
  plan: Plan,
  before: StoredItem | null,
  { today }: Pick<Context, "today">,
): Plan & Pick<StoredItem, "paysBack"> {
  if (plan.entryKind !== "move" || plan.rule.repeats !== "once") return { ...plan, paysBack: null }
  const facts = factsOf(stored, today)
  const isSame =
    before !== null &&
    before.accountId === plan.accountId &&
    before.toAccountId === plan.toAccountId &&
    leftToPayBack(facts, before.id) === plan.amount
  if (isSame) return { ...plan, amount: before.amount, paysBack: before.paysBack }
  // Somebody typed what is still to pay. What was paid of it stays paid.
  const paid = before === null ? 0 : paidOfPlan(facts, { ...plan, id: before.id })
  const amount = plan.amount + paid
  const isBack = paysBackIn(facts, { ...plan, id: before?.id ?? "" }) !== null
  return { ...plan, amount, paysBack: isBack ? amount : paid > 0 ? 0 : null }
}
