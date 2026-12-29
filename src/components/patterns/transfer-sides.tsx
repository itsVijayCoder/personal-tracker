"use client"

import { cn } from "cn"
import type { ReactNode } from "react"
import { type Colour, colours } from "./colours"
import { Icon, type IconName } from "./icon"
import { opens } from "./panel-chips"

interface Side {
  name: string
  icon: IconName
  /** Left out for a person. */
  colour?: Colour
  /** What is in it, or open with them. */
  note: ReactNode
}

interface TransferSidesProps {
  /** Null while nothing is chosen. */
  from: Side | null
  to: Side | null
  open: string | null
  onOpen: (side: "from" | "to") => void
  onSwap: () => void
  /** The id of the space in which a side is chosen. */
  space: string
}

/** Where money leaves and where it arrives, one above the other, and a button that swaps them. */
export function TransferSides({ from, to, open, onOpen, onSwap, space }: TransferSidesProps) {
  const sides = [
    { id: "from", label: "From", side: from },
    { id: "to", label: "To", side: to },
  ] as const
  return (
    <div
      role="group"
      aria-label="From and to"
      className="relative grid shrink-0 grid-cols-1 gap-1.75 pt-0.5"
    >
      {sides.map(({ id, label, side }) => (
        <button
          key={id}
          type="button"
          {...opens(id, { space, open })}
          onClick={() => {
            onOpen(id)
          }}
          className="press edge flex min-h-15 flex-wrap items-center gap-x-2.75 gap-y-0.5 rounded-[18px] bg-secondary py-1.5 pr-16 pl-3 text-left ring-foreground ring-inset aria-expanded:ring-2 short:min-h-13.5"
        >
          <span
            className={cn(
              "edge grid size-9.5 shrink-0 place-items-center rounded-[14px]",
              side?.colour === undefined ? "bg-card" : `text-on-account ${colours[side.colour]}`,
            )}
          >
            <Icon name={side?.icon ?? "plus"} className="size-5" />
          </span>
          <span className="min-w-0 flex-[1_1_5rem]">
            <span className="block text-xs leading-tight text-muted-foreground">{label}</span>{" "}
            <span className="block truncate font-semibold">{side?.name ?? "Choose"}</span>
          </span>{" "}
          {side && <span className="text-sm text-muted-foreground tabular-nums">{side.note}</span>}
        </button>
      ))}
      <button
        type="button"
        aria-label="Swap from and to"
        disabled={to === null}
        onClick={onSwap}
        className="press edge absolute top-1/2 right-2.5 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-card shadow-box ring-1 ring-border"
      >
        <Icon name="swap" className="size-5 rotate-90" />
      </button>
    </div>
  )
}
