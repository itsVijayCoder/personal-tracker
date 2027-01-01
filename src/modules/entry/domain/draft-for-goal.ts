import type { EntryInput, MoneyLists } from "@/modules/money/domain"
import type { MoneySnapshot } from "@/modules/timeline/domain"
import type { Paise } from "@/shared/money"
import { askedAbout } from "./before-check"
import { type Draft, missing, newDraft, reduceDraft } from "./draft"
import { keypadOf } from "./keypad"
import { sendingOf } from "./sending"
import { shortcutsIn } from "./shortcuts"
import { askedOf } from "./offers"

interface Known {
  lists: MoneyLists
  snapshot: MoneySnapshot
}

/** The Add screen as it opens to save for a goal. Null when there is nothing to save from or into. */
export function draftForGoal(
  goalId: string,
  amount: Paise | null,
  { lists, snapshot }: Known,
  id: string,
): Draft | null {
  const shortcut = shortcutsIn(lists, snapshot).find(({ kind }) => kind === "save")
  if (shortcut?.fromId == null) return null
  const empty = newDraft({ id, mode: "move", today: snapshot.today }, lists)
  const draft = reduceDraft(empty, { do: "shortcut", shortcut }, lists)
  return {
    ...draft,
    ...{ goalId, goalChosen: true },
    ...(amount !== null && { keypad: keypadOf(amount), filled: true }),
  }
}

/** The entry of a draft that somebody has nothing more to say about. Otherwise null. */
export function readyEntry(draft: Draft, { lists, snapshot }: Known): EntryInput | null {
  if (missing(draft, lists, snapshot.today) !== null) return null
  // "No" stands there already, but in one tap nobody would see that it is asked.
  if (askedAbout(draft, snapshot, lists).length > 0) return null
  const { isAsking, answered } = askedOf(draft, snapshot)
  if (isAsking || answered !== null) return null
  const sent = sendingOf(draft, lists, snapshot)
  return sent.as === "entry" ? sent.input : null
}
