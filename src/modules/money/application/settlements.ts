import {
  isPastSettled,
  type Settlement,
  type StoredItem,
  type StoredSettlement,
} from "@/modules/timeline/domain"
import type { Change } from "@/shared/commit"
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

export const paysOther = () => new AppError("rule", "This entry pays something else already.")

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
    throw paysOther()
  }
  return letGo(stored, known, bill, when)
}
