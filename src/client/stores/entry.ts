import { create } from "zustand"
import { type Draft, draftOf, isWritten, type Sending } from "@/modules/entry/domain"
import type { EntryKind, SeenEntry } from "@/modules/money/domain"

/** The Add screen, and the entry that is half-written on it. In memory only, and never sent. */
interface EntryScreenState {
  open: boolean
  /** What it opens as. */
  mode: EntryKind
  /** Another one each time it opens, so that the form starts again. */
  times: number
  /** Null until something was done. It stays while the sheet goes away. */
  draft: Draft | null
  /** It was sent and has no answer yet. */
  saving: boolean
  /** What was sent last, until an answer says what became of it. It may be stored. */
  unanswered: Sending | null
  /** What was asked for while an entry had no answer yet. It opens once that one is stored. */
  next: (() => void) | null
  /** What the last try to save came to, until something else is done, and how amounts were then. */
  said: { words: string; wrong: boolean; hidden?: boolean } | null
}

const atRest = {
  ...{ open: false, draft: null, saving: false },
  ...{ unanswered: null, next: null, said: null },
}

export const useEntryScreen = create<EntryScreenState>()(() => ({
  ...atRest,
  mode: "out",
  times: 0,
}))

/** Opens the screen, unless an entry on it has no answer yet. That one comes first. */
const openOnce = (fill: Pick<EntryScreenState, "mode"> & { draft?: Draft }): void => {
  const open = () => {
    useEntryScreen.setState(({ times }) => ({ ...atRest, ...fill, open: true, times: times + 1 }))
  }
  if (useEntryScreen.getState().saving) useEntryScreen.setState({ open: true, next: open })
  else open()
}

export const openEntry = (mode: EntryKind = "out"): void => {
  openOnce({ mode })
}

/** Opens one that is there already, to change or delete it. */
export const openEntryToChange = (entry: SeenEntry): void => {
  openOnce({ mode: entry.kind, draft: draftOf(entry) })
}

/** Opens it with something filled in, such as the bill that it pays. */
export const openEntryWith = (draft: Draft): void => {
  openOnce({ mode: draft.mode, draft })
}

/** Closes it for good. What was half-written is gone. */
export const closeEntry = (): void => {
  useEntryScreen.setState(atRest)
}

/** The entry is stored. What was asked for meanwhile takes its place. */
export const finishEntry = (): void => {
  const { next } = useEntryScreen.getState()
  closeEntry()
  next?.()
}

/** Whether closing the screen would lose something. */
export const holdsWork = ({
  draft,
  unanswered,
}: Pick<EntryScreenState, "draft" | "unanswered">): boolean =>
  draft !== null && (isWritten(draft) || unanswered !== null)

/** The page goes away behind a lock. Something half-written is there again when it comes back. */
export const lockEntry = (): void => {
  useEntryScreen.setState((now) => {
    const { open, draft, saving } = now
    // One that was sent comes back too, as nobody knows whether it was stored.
    const stays = draft !== null && (saving || (open && (draft.editing === null || holdsWork(now))))
    return stays ? { open: true, saving: false, next: null } : atRest
  })
}
