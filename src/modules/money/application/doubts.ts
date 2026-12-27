import { doubtsAbout, type Match, matchesOf } from "@/modules/entry/domain"
import type { DateKey } from "@/shared/date"
import { AppError } from "@/shared/errors"
import type { EntryInput, StoredEntry } from "../domain"
import type { EntryStep } from "./after"
import { factsOf } from "./facts"
import { entryOf } from "./listed"
import type { StoredLists } from "./ports"

const nameOf = ({ accounts }: StoredLists, match: Match): string =>
  match.of === "item"
    ? match.item.name
    : `the bill of ${accounts.find(({ id }) => id === match.id)?.name ?? "the card"}`

/**
 * Refuses an entry that looks like something that is due, or that the app took for paid, until
 * somebody has said whether it is. Otherwise it would count beside it.
 */
export function refuseDoubts(
  stored: StoredLists,
  { before, after }: EntryStep,
  {
    today,
    notFor,
    of,
  }: { today: DateKey; notFor: EntryInput["notFor"]; /** Of one kind alone. */ of?: Match["of"] },
): void {
  if (after === null) return
  const about = { before: before && entryOf(before), notFor }
  const [doubt] = doubtsAbout(entryOf(after), about, factsOf(stored, today)).filter(
    (match) => of === undefined || match.of === of,
  )
  if (doubt === undefined) return
  throw new AppError("conflict", `This may be ${nameOf(stored, doubt)}. Say whether it is.`)
}

/** Refuses what a planned transfer pays while the bill of its card is taken as paid already. */
export function refuseTwice(
  stored: StoredLists,
  { before, after }: { before: StoredEntry | null; after: StoredEntry },
  today: DateKey,
): void {
  if (after.kind !== "move") return
  const entry = { ...entryOf(after), itemId: null }
  const bill = matchesOf(entry, before && entryOf(before), factsOf(stored, today)).find(
    ({ of, asks }) => of === "card-bill" && asks,
  )
  if (bill === undefined) return
  const name = stored.accounts.find(({ id }) => id === bill.id)?.name ?? "the card"
  throw new AppError(
    "rule",
    `The bill of ${name} was taken as paid already. Say first that it has not gone out yet.`,
  )
}
