"use client"

import type { ReactNode } from "react"
import type { Paise } from "@/shared/money"
import { Amount } from "./amount"
import { AnimatedAmount } from "./animated-amount"

interface SkyFigureProps {
  /** What the figure is. */
  above: string
  /** Null while it is on its way, left out when nobody knows it. */
  value?: Paise | null
  /** What it means. */
  below?: ReactNode
  /** It goes with the finger, so it does not count to its value. */
  isFollowing?: boolean
}

/** The lead figure of Home between its two lines of words, in the sky. */
export function SkyFigure({ above, value, below, isFollowing = false }: SkyFigureProps) {
  return (
    <div className="@container text-[1rem] font-medium [--room:100cqw]">
      <p>{above}</p>
      {value !== undefined && (
        <p className="mt-0.75 mb-1 text-4xl">
          {value === null ? (
            <>
              <span
                aria-hidden
                className="edge inline-block h-[0.8em] w-[3em] rounded-md bg-glass"
              />
              <span role="status" className="sr-only">
                Working it out…
              </span>
            </>
          ) : isFollowing ? (
            <Amount value={value} size="figure" />
          ) : (
            <AnimatedAmount value={value} />
          )}
        </p>
      )}
      <p className="min-h-[1lh]">{below}</p>
    </div>
  )
}
