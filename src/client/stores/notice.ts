import { create } from "zustand"

/** What to tell the person about a change. It stays until the next one takes its place. */
export type Notice =
  | {
      kind: "stored"
      message: string
      onUndo: (() => void) | null
      /** A page outside the app on which somebody has to go on. */
      link?: { label: string; href: string }
    }
  | { kind: "refused"; message: string; onRetry: (() => void) | null }

export const useNotice = create<{ notice: Notice | null }>()(() => ({ notice: null }))
