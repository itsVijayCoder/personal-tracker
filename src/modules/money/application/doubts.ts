import { doubtsAbout } from "@/modules/entry/domain"
import type { DateKey } from "@/shared/date"
import { AppError } from "@/shared/errors"
import type { EntryInput } from "../domain"
import type { EntryStep } from "./after"
import { factsOf } from "./facts"
import type { StoredLists } from "./ports"

/**
 * Refuses an entry that looks like something that is due, or that the app took for paid, until
 * somebody has said whether it is. Otherwise it would count beside it.
 */
export function refuseDoubts(
  stored: StoredLists,
  { before, after }: EntryStep,
  { today, notFor }: { today: DateKey; notFor: EntryInput["notFor"] },
): void {
  if (after === null) return
  const about = { before: before && before, notFor }
  const [doubt] = doubtsAbout(after, about, factsOf(stored, today))
  if (doubt === undefined) return
  throw new AppError("conflict", `This may be ${doubt.item.name}. Say whether it is.`)
}
