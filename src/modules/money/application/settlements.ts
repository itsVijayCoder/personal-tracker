import {
  isPastSettled,
  type PayingBack,
  type Settlement,
  type StoredItem,
  type StoredSettlement,
} from "@/modules/timeline/domain"
import type { Change } from "@/shared/commit"
import { addDays } from "@/shared/date"
import { AppError } from "@/shared/errors"
import { invariant } from "@/shared/invariant"
import type { Context } from "@/shared/use-case"
import { type BillAnswer, type EntryInput, paysTheSame } from "../domain"
import { stateOf } from "./items"
import type { KnownEntry, MoneyRows, StoredLists } from "./ports"
import { isPersonIn, newRow } from "./rows"

type When = Pick<Context, "now" | "today">

/** Says what became of one date of an item, whether or not something was known of it before. */
export function settlementChange(
  stored: StoredLists,
  item: StoredItem,
  before: StoredSettlement | null,
  settled: Omit<Settlement, "itemId">,
  { now, today }: When,
): Change<MoneyRows> {
  const pastSettled = isPastSettled(stateOf(stored, item, today), settled.date, now)
  return before === null
    ? {
        op: "insert",
        table: "settlements",
        row: { ...newRow(), itemId: item.id, ...settled, pastSettled },
      }
    : { op: "update", table: "settlements", before, after: { ...before, ...settled, pastSettled } }
}

/**
 * What somebody said of dates that go to another item, as the one before it ends, or to other days of
 * the same: that they have not gone out yet. Without it time would settle them after all. Whether
 * anything is open before them there, nobody knows any more.
 */
export const reopenedWith = (
  { settlements }: Pick<StoredLists, "settlements">,
  ended: Pick<StoredItem, "id">,
  started: Pick<StoredItem, "id" | "startsOn">,
): Change<MoneyRows>[] =>
  settlements
    .filter(({ itemId, result }) => itemId === ended.id && result === "reopened")
    .filter(({ date }) => date >= started.startsOn)
    .map((before) => ({
      ...{ op: "update", table: "settlements", before },
      after: { ...before, itemId: started.id, pastSettled: false },
    }))

/** Nothing of it is due any more, also not on the days that are over. */
export function endWholly(
  stored: StoredLists,
  row: StoredItem,
  { waiting, next }: Pick<PayingBack, "waiting" | "next">,
  when: When,
): Change<MoneyRows>[] {
  const known = stored.settlements.filter(({ itemId }) => itemId === row.id)
  const skipped = waiting.map((date) => {
    const before = known.find((one) => one.date === date) ?? null
    const settled = { date, result: "skipped", transactionId: null } as const
    return settlementChange(stored, row, before, settled, when)
  })
  if (next === null) return skipped
  // One that has no past at all is deleted, as when somebody ends it by hand.
  const hasPast = known.length > 0 || waiting.length > 0 || row.startsOn <= when.today
  return [
    ...skipped,
    hasPast
      ? { op: "update", table: "items", before: row, after: { ...row, endsOn: addDays(next, -1) } }
      : { op: "delete", table: "items", before: row },
  ]
}

/** What becomes of the bill that an entry paid and pays no more. Nothing when it paid none. */
export function letGo(
  stored: StoredLists,
  known: KnownEntry | null,
  bill: BillAnswer | undefined,
  when: When,
): Change<MoneyRows>[] {
  const settlement = known?.settlement ?? null
  if (settlement === null) return []
  const item = stored.items.find(({ id }) => id === settlement.itemId)
  invariant(item !== undefined, "a settlement of an item that is not there")
  if (bill === undefined) {
    throw new AppError(
      "rule",
      `It paid ${item.name}. Say whether that has not gone out yet, or is skipped.`,
      { bill: "Choose one." },
    )
  }
  const settled = { date: settlement.date, result: bill, transactionId: null }
  return [settlementChange(stored, item, settlement, settled, when)]
}

/**
 * The same for an entry that is to pay something else. One that can go on paying what it paid is
 * refused.
 */
export function turned(
  stored: StoredLists,
  known: KnownEntry | null,
  { bill, ...after }: Pick<EntryInput, "kind" | "accountId" | "toAccountId" | "bill">,
  when: When,
): Change<MoneyRows>[] {
  if (known?.settlement && paysTheSame(known.row, after, isPersonIn(stored))) {
    throw new AppError("rule", "This entry pays something else already.")
  }
  return letGo(stored, known, bill, when)
}
