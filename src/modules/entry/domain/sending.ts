import type { EntryInput, MoneyLists, PayBillInput } from "@/modules/money/domain"
import type { MoneySnapshot, SaveItemInput, SettleInput } from "@/modules/timeline/domain"
import { type Draft, toEntry } from "./draft"
import { chosenIn, offersFor } from "./offers"
import { isPlanned, toItem } from "./planned"

/** What goes to the server for a draft: an entry, by itself or with what it plans or pays. */
export type Sending =
  | { as: "entry"; input: EntryInput }
  | { as: "plan"; input: SaveItemInput }
  | { as: "settle"; input: SettleInput & { entry: EntryInput } }
  | { as: "pay-bill"; input: PayBillInput }

/** Only for a draft that nothing is missing from, and with every question answered. */
export function sendingOf(draft: Draft, lists: MoneyLists, snapshot: MoneySnapshot): Sending {
  if (isPlanned(draft, snapshot.today)) {
    return { as: "plan", input: toItem(draft, lists, snapshot.today) }
  }
  const entry = toEntry(draft)
  const { paysOff } = draft
  const match = chosenIn(offersFor(draft, snapshot))
  if (match?.of === "item") {
    return { as: "settle", input: { itemId: match.id, date: match.due, result: "paid", entry } }
  }
  const statementDate = match?.statementDate ?? paysOff?.statementDate ?? null
  const cardId = match?.id ?? paysOff?.cardId
  if (statementDate === null || cardId === undefined) return { as: "entry", input: entry }
  // An amount that was filled in is all that is left. One that was typed is what was paid.
  const whole = paysOff !== null
  return { as: "pay-bill", input: { cardId, statementDate, entry, whole } }
}

/** The entry that goes with it. Something planned need not have one yet. */
export const entrySent = ({ as, input }: Exclude<Sending, { as: "plan" }>): EntryInput =>
  as === "entry" ? input : input.entry
