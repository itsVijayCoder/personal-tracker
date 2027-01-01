import {
  type Filled,
  filledIn,
  leftOfPlans,
  roomFor,
  type StoredItem,
} from "@/modules/timeline/domain"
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
export const endPlan = (row: StoredItem, { now }: Pick<Context, "now">): Changes[number] =>
  update(row, { ...row, status: "ended", until: now })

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
 * where the payments would go to other plans by it, as nobody meant to change those. What was paid stays
 * on the old day then, and waits there again when it turns out not to have been paid.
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
  const old = { ...before, ...newRow(), clientId: null }
  const insert = (row: StoredItem) => ({ op: "insert", table: "items", row }) as const
  if (isNew) return [update(before, after), insert({ ...old, status: "ended", until: now })]
  const paid = leftOfPlans(factsOf(stored, today)).get(before.id)?.paid ?? 0
  return [
    update(before, { ...after, amount: before.amount - paid, since: now }),
    ...(paid === 0 ? [] : [insert({ ...old, seriesId: old.id, amount: paid })]),
  ]
}

/** So long after its day a plan with nothing left can go. No payment of it is changed any more. */
const longOver = 365

const isPlan = ({ since, status }: StoredItem) => since !== null && status === "active"

/** The plans of accounts that are closed. They end, or would come back once there is more to pay. */
export function plansOnClosed({
  accounts,
  items,
}: Pick<StoredLists, "accounts" | "items">): StoredItem[] {
  const closed = new Set(accounts.flatMap(({ id, closedAt }) => (closedAt === null ? [] : [id])))
  return items.filter(
    (row) => isPlan(row) && (closed.has(row.accountId) || closed.has(row.toAccountId ?? "")),
  )
}

/** The plans that were paid back long ago. */
export function plansOver(stored: StoredLists, { today }: Pick<Context, "today">): StoredItem[] {
  const old = stored.items.filter((row) => isPlan(row) && row.startsOn < addDays(today, -longOver))
  if (old.length === 0) return []
  const left = leftIn(stored, { today })
  return old.filter((row) => left(row) === 0)
}

/** An amount that nobody typed is not what it stood for any more. */
export const oldAmount = () =>
  new AppError("conflict", "Something else is open by now. Look at the amount and save it again.")

/** Refuses an amount that the app filled in, when that is another one by now. */
export function refuseOld(
  stored: StoredLists,
  entry: Entry,
  { fills, ...about }: Omit<Filled, "fills"> & { fills: string | undefined },
  { today }: Pick<Context, "today">,
): void {
  if (fills === undefined) return
  if (filledIn(factsOf(stored, today), entry, { fills, ...about }) !== entry.amount)
    throw oldAmount()
}
