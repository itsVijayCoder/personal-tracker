"use client"

import type { ReactNode } from "react"
import type { Paise } from "@/shared/money"
import { Amount } from "./amount"
import { AnimatedAmount } from "./animated-amount"

interface SkyFigureProps {
  /** What the figure is, where the title of the page does not say it. */
  above?: ReactNode
  /** A question that is answered elsewhere, such as "How?". */
  ask?: { label: string; onPress: () => void }
  /** Null while it is on its way, left out when nobody knows it. */
  value?: Paise | null
  /** What it means. */
  below?: ReactNode
  /** It goes with the finger, so it does not count to its value. */
  isFollowing?: boolean
}

/** The lead figure of a page with its words, in the sky or below the title. */
export function SkyFigure({ above, ask, value, below, isFollowing = false }: SkyFigureProps) {
  return (
    <div className="@container text-[1rem] font-medium [--room:100cqw]">
      {ask === undefined ? (
        above !== undefined && <p>{above}</p>
      ) : (
        // Drawn as one line of text, answers to 44.
        <button
          type="button"
          onClick={ask.onPress}
          className="relative block text-left font-medium after:absolute after:-inset-x-2 after:-inset-y-2.75"
        >
          {above}{" "}
          <span className="ml-1.25 font-semibold underline underline-offset-3">{ask.label}</span>
        </button>
      )}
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
