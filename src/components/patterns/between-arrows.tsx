"use client"

import type { ReactNode } from "react"
import { Icon } from "./icon"

interface Way {
  label: string
  /** Null where there is nothing more that way. */
  onPress: (() => void) | null
}

interface BetweenArrowsProps {
  before: Way
  after: Way
  /** What is shown now. It is read out when it changes. */
  children: ReactNode
}

/** One of many in a row, such as a month, with an arrow to the one on each side. */
export function BetweenArrows({ before, after, children }: BetweenArrowsProps) {
  return (
    <span className="-ml-3.5 flex items-center">
      <Arrow {...before} icon="back" />
      <span role="status" className="-mx-1">
        {children}
      </span>
      <Arrow {...after} icon="forward" />
    </span>
  )
}

/** One that leads no further keeps the focus of whoever came here with it. */
function Arrow({ label, onPress, icon }: Way & { icon: "back" | "forward" }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-disabled={onPress === null}
      onClick={() => onPress?.()}
      // It answers to 44 and takes the height of its line.
      className="press -my-3 grid size-11 shrink-0 place-items-center aria-disabled:cursor-default aria-disabled:opacity-30"
    >
      <Icon name={icon} className="size-4.25" />
    </button>
  )
}
