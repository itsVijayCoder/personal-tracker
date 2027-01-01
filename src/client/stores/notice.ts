import { create } from "zustand"

/** What to tell the person about a change. It stays until the next one takes its place. */
export type Notice =
  | {
      kind: "stored"
      message: string
      /** Goals that hold nothing now. That is an amount, so they are named only while those show. */
      emptied?: readonly string[]
      onUndo: (() => void) | null
      /** A page outside the app on which somebody has to go on. */
      link?: { label: string; href: string }
    }
  | { kind: "refused"; message: string; onRetry: (() => void) | null }

export const useNotice = create<{ notice: Notice | null }>()(() => ({ notice: null }))

/** What a stored change came to, in one sentence after the other. */
export const wordsOf = (
  { message, emptied = [] }: Pick<Extract<Notice, { kind: "stored" }>, "message" | "emptied">,
  { hidden }: { hidden: boolean },
): string =>
  [message, ...(hidden ? [] : emptied).map((name) => `${name} holds nothing now`)].join(". ")
