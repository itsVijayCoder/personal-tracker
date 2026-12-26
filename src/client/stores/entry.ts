import { create } from "zustand"
import type { Draft } from "@/modules/entry/domain"
import type { EntryInput, EntryKind } from "@/modules/money/domain"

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
  unanswered: EntryInput | null
  /** What the last try to save came to, until something else is done. */
  said: { words: string; wrong: boolean } | null
}

const atRest = { open: false, draft: null, saving: false, unanswered: null, said: null }

export const useEntryScreen = create<EntryScreenState>()(() => ({
  ...atRest,
  mode: "out",
  times: 0,
}))

export const openEntry = (mode: EntryKind = "out"): void => {
  useEntryScreen.setState(({ times }) => ({ ...atRest, open: true, mode, times: times + 1 }))
}

/** Closes it for good. What was half-written is gone. */
export const closeEntry = (): void => {
  useEntryScreen.setState(atRest)
}

/** The page goes away behind a lock. Something half-written is there again when it comes back. */
export const lockEntry = (): void => {
  useEntryScreen.setState(({ open, draft }) =>
    open && draft !== null ? { saving: false } : atRest,
  )
}
