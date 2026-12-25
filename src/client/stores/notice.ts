import { create } from "zustand"

/** What to tell the person about a change. It stays until the next one takes its place. */
export type Notice =
  | { kind: "stored"; message: string; onUndo: (() => void) | null }
  | { kind: "refused"; message: string; onRetry: (() => void) | null }

export const useNotice = create<{ notice: Notice | null }>()(() => ({ notice: null }))
