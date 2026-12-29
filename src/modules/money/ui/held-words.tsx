"use client"

import type { ReactNode } from "react"
import type { useHeld } from "./use-held"

type Held = Pick<ReturnType<typeof useHeld>, "isHeld" | "isLost" | "refusal">

/** What the button of a form says while its change waits for an answer. */
export const saveWords = ({ isHeld, isLost }: Held, save: string): string =>
  isLost ? "Try again" : isHeld ? "Saving…" : save

interface HeldWordsProps {
  held: Held
  /** What is said while there is no answer to wait for. */
  children?: ReactNode
}

/** Why it was not stored, or that nobody knows. */
export const HeldWords = ({ held: { refusal, isLost }, children }: HeldWordsProps) => (
  <>
    {refusal !== null && (
      <p role="alert" className="text-sm font-semibold text-destructive">
        {refusal}
      </p>
    )}
    <p role="status" className="min-h-5 text-sm text-muted-foreground">
      {isLost ? "The last try may have worked. Try again to be sure." : children}
    </p>
  </>
)
