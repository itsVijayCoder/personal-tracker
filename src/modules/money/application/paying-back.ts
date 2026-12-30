import {
  leftToPayBack,
  paidOff,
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
import { entryChange, storedAfter } from "./after"
import { factsOf } from "./facts"
import type { KnownEntry, MoneyRows, StoredLists } from "./ports"
import { settlementChange } from "./settlements"

type Changes = Change<MoneyRows>[]

const rowIn = ({ items }: StoredLists, id: string) => {
  const row = items.find((one) => one.id === id)
  invariant(row !== undefined, "something planned that is not stored")
  return row
}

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
  const hasPast = known.length > 0 || waiting.length > 0 || row.startsOn <= context.today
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

/** A payment that somebody says is something else pays nobody back, so what was planned goes on. */
export const paysElse = ({ items }: StoredLists, notFor: readonly string[] = []): Changes =>
  items
    .filter(({ id, paysBack }) => paysBack !== null && notFor.includes(id))
    .map((before) => ({
      op: "update",
      table: "items",
      before,
      after: { ...before, paysBack: null },
    }))

/**
 * What a date of an item is still to pay back, as if these entries were not there, and nothing was
 * said of that date. Null when it pays nobody back.
 */
export function leftFor(
  stored: StoredLists,
  item: StoredItem,
  { gone, settlement }: { gone: readonly StoredEntry[]; settlement: StoredSettlement | null },
  { today }: Pick<Context, "today">,
): Paise | null {
  if (item.paysBack === null) return null
  const changes: Changes = gone.map((before) => entryChange({ before, after: null }))
  if (settlement !== null) {
    const after = { ...settlement, result: "reopened", transactionId: null } as const
    changes.push({ op: "update", table: "settlements", before: settlement, after })
  }
  return leftToPayBack(factsOf(storedAfter(stored, changes, today), today), item.id)
}

/**
 * What becomes of the date that an entry paid, once it pays only a part of it: the rest is open.
 * Nothing when it still pays all.
 */
export function openRest(
  stored: StoredLists,
  known: KnownEntry | null,
  after: Pick<StoredEntry, "amount">,
  context: Context,
): Changes {
  const settlement = known?.settlement ?? null
  if (known === null || settlement === null) return []
  const row = rowIn(stored, settlement.itemId)
  const left = leftFor(stored, row, { gone: [known.row], settlement }, context)
  if (left === null || after.amount >= left) return []
  const reopened = { date: settlement.date, result: "reopened", transactionId: null } as const
  return [settlementChange(stored, row, settlement, reopened, context)]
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
  return { ...plan, paysBack: paysBackIn(facts, { ...plan, id: before?.id ?? "" }) }
}
