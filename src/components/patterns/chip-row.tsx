"use client"

import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"

interface ChipRowProps {
  label: string
  chips: readonly { id: string; name: string }[]
  value: string | null
  onPress: (id: string) => void
  /** What makes one more. */
  children?: ReactNode
}

/** Things to pick in one line that scrolls by itself, to the edges of a phone. */
export function ChipRow({ label, chips, value, onPress, children }: ChipRowProps) {
  return (
    <div
      role="group"
      aria-label={label}
      className="-mx-4 flex min-h-12 shrink-0 items-center gap-1.75 overflow-x-auto overscroll-x-contain px-4 py-0.5 [scrollbar-width:none] pair:mx-0 pair:flex-wrap pair:px-0"
      data-base-ui-swipe-ignore
    >
      {chips.map(({ id, name }) => (
        <Button
          key={id}
          variant="secondary"
          size="pill"
          aria-pressed={id === value}
          onClick={() => {
            onPress(id)
          }}
          className="text-sm whitespace-nowrap aria-pressed:bg-primary aria-pressed:text-primary-foreground"
        >
          <span className="truncate">{name}</span>
        </Button>
      ))}
      {children}
    </div>
  )
}
