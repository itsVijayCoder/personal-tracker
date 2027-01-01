import type { EntryInput, MoneyLists, PayBillInput } from "@/modules/money/domain"
import {
  type MoneySnapshot,
  type SaveItemInput,
  seenChecks,
  type SettleInput,
} from "@/modules/timeline/domain"
import { invariant } from "@/shared/invariant"
import { cardPaid, type Draft, isAsExpected, isPlanned, toEntry } from "./draft"
import { askedOf } from "./offers"
import { toItem } from "./planned"

/** What goes to the server for a draft: an entry, by itself or with what it plans or pays. */
export type Sending =
  | { as: "entry"; input: EntryInput }
  | { as: "plan"; input: SaveItemInput }
  | { as: "settle"; input: SettleInput & { entry: EntryInput } }
  | { as: "pay-bill"; input: PayBillInput }

/** Only for a draft that nothing is missing from, and with every question answered. */
export function sendingOf(draft: Draft, lists: MoneyLists, snapshot: MoneySnapshot): Sending {
  const { match, paysBill, answered } = askedOf(draft, snapshot)
  const said = {
    ...(paysBill !== undefined && { paysBill }),
    ...seenChecks(snapshot, toEntry(draft)),
  }
  if (isPlanned(draft, snapshot.today)) {
    const item = toItem(draft, lists, snapshot.today)
    const { entry } = item
    return { as: "plan", input: { ...item, ...(entry && { entry: { ...entry, ...said } }) } }
  }
  // By itself it would count twice.
  invariant(answered === null, "something that is not open any more")
  const entry = { ...toEntry(draft), ...said }
  if (match !== null) {
    const about = { itemId: match.id, date: match.due, result: "paid" } as const
    const isOpened = match.id === draft.openedFor?.itemId
    const expected = isOpened && isAsExpected(draft) && { fills: match.id }
    return { as: "settle", input: { ...about, entry: { ...entry, ...expected } } }
  }
  // An amount that was filled in is all that is left. One that was typed is what was paid.
  const paysOff = cardPaid(draft)
  return paysOff !== null && paysOff.statementDate === paysBill && typeof paysBill === "string"
    ? { as: "pay-bill", input: { cardId: paysOff.cardId, statementDate: paysBill, entry } }
    : { as: "entry", input: entry }
}

/** The entry that goes with it. Something planned need not have one yet. */
export const entrySent = ({ as, input }: Exclude<Sending, { as: "plan" }>): EntryInput =>
  as === "entry" ? input : input.entry
