import { allOf, cappedBy, leftOfPlans, roomFor, type StoredItem } from "@/modules/timeline/domain"
import type { Entry } from "../domain"
import type { Change } from "@/shared/commit"
import { addDays } from "@/shared/date"
import { AppError } from "@/shared/errors"
import type { Paise } from "@/shared/money"
import type { Context } from "@/shared/use-case"
import { storedAfter } from "./after"
import { factsOf } from "./facts"
import type { MoneyRows, StoredLists } from "./ports"
import { newRow } from "./rows"

type Changes = Change<MoneyRows>[]
type When = Pick<Context, "today" | "now">

const update = (before: StoredItem, after: StoredItem): Changes[number] => ({
  ...{ op: "update", table: "items", before, after },
})

/** Ends a plan for good. What was paid of it by now stays paid, and pays nothing else. */
export const endPlan = (row: StoredItem): Changes[number] =>
  update(row, { ...row, status: "ended" })

/** What is left of each plan that goes on. */
const leftIn = (stored: StoredLists, { today }: Pick<Context, "today">) => {
  const all = leftOfPlans(factsOf(stored, today))
  return (row: Pick<StoredItem, "id">): Paise => all.get(row.id)?.left ?? 0
}

/** What is left of a plan. Zero when it is over. */
export const leftOf = (
  stored: StoredLists,
  row: Pick<StoredItem, "id">,
  when: Pick<Context, "today">,
): Paise => leftIn(stored, when)(row)

/**
 * The moment at which something is planned to pay somebody back. Null for what does something else.
 * More than is open and not planned yet is refused.
 */
export function promisedAt(
  stored: StoredLists,
  item: Parameters<typeof roomFor>[1],
  { today, now }: When,
): number | null {
  // Nothing else can be one, so the facts are not worked out for it.
  if (item.entryKind !== "move" || item.rule.repeats !== "once") return null
  const room = roomFor(factsOf(stored, today), item)
  if (room === null) return null
  if (item.amount > room.most) {
    const words = `This is more than is open with ${room.name} and has no day yet.`
    throw new AppError("rule", words, { amount: words })
  }
  return now
}

/**
 * What a change makes of a plan, in the row that it has. One that says another amount, or something
 * else, is a new promise: the old one ends beside it and keeps what was paid of it. So is another day
 * where the payments would go to other plans by it, as nobody meant to change those.
 */
export function planChanges(
  stored: StoredLists,
  { before, after, isNew }: { before: StoredItem; after: StoredItem; isNew: boolean },
  { today, now }: When,
): Changes {
  const kept = [update(before, after)]
  const paidOfOthers = (lists: StoredLists) =>
    JSON.stringify(
      Array.from(leftOfPlans(factsOf(lists, today)), ([id, { paid }]) => [id, paid] as const)
        .filter(([id]) => id !== before.id)
        .sort(),
    )
  if (!isNew && paidOfOthers(stored) === paidOfOthers(storedAfter(stored, kept, today))) return kept
  const anew = { ...after, amount: leftOf(stored, before, { today }), since: now }
  return [
    update(before, isNew ? after : anew),
    {
      ...{ op: "insert", table: "items" },
      row: { ...before, ...newRow(), clientId: null, status: "ended" },
    },
  ]
}

/** So long after its day a plan with nothing left can go. No payment of it is changed any more. */
const longOver = 365

/** The plans that were paid back long ago. */
export function plansOver(stored: StoredLists, { today }: Pick<Context, "today">): StoredItem[] {
  const old = stored.items.filter(
    ({ since, status, startsOn }) =>
      since !== null && status === "active" && startsOn < addDays(today, -longOver),
  )
  if (old.length === 0) return []
  const left = leftIn(stored, { today })
  return old.filter((row) => left(row) === 0)
}

/** Those of an account with nothing left end with it, or it would come back to pay them. */
export function endPlansOf(stored: StoredLists, accountId: string, when: When): Changes {
  const own = stored.items.filter(
    (row) =>
      row.since !== null &&
      row.status === "active" &&
      (row.accountId === accountId || row.toAccountId === accountId),
  )
  if (own.length === 0) return []
  const left = leftIn(stored, when)
  return own.filter((row) => left(row) === 0).map(endPlan)
}

/** An amount that nobody typed is not what it stood for any more. */
export const oldAmount = () =>
  new AppError("conflict", "Something else is open by now. Look at the amount and save it again.")

/**
 * Refuses an amount that the app filled in for all of something, when that is another one by now.
 * What is `paid` to a loan is no more than is owed on it.
 */
export function refuseOld(
  stored: StoredLists,
  entry: Parameters<typeof allOf>[2] & Pick<Entry, "amount">,
  fills: string | undefined,
  { today, paid = null }: Pick<Context, "today"> & { paid?: Entry | null },
): void {
  if (fills === undefined) return
  const facts = factsOf(stored, today)
  const all = allOf(facts, fills, entry)
  const taken = all !== null && paid ? cappedBy(facts, { ...paid, amount: all }).amount : all
  if (taken !== entry.amount) throw oldAmount()
}
