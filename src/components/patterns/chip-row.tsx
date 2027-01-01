"use client"

import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Icon, type IconName } from "./icon"
import { showWhatTabReached } from "./show-what-tab-reached"

interface ChipRowProps {
  label: string
  chips: readonly { id: string; name: string; icon?: IconName }[]
  /** The one that is chosen. Left out where a chip does something and stays as it is. */
  value?: string | null
  onPress: (id: string) => void
  /** What stands before them. */
  first?: ReactNode
  /** What makes one more. */
  children?: ReactNode
}

/** Things to pick in one line that scrolls by itself, to the edges of a phone. */
export function ChipRow({ label, chips, value, onPress, first, children }: ChipRowProps) {
  return (
    <div
      role="group"
      aria-label={label}
      className="-mx-4 -my-0.5 flex min-h-13 shrink-0 items-center gap-1.75 scroll-px-1 overflow-x-auto overscroll-x-contain px-4 py-1 [scrollbar-width:none] wide:-mx-1 wide:flex-wrap wide:px-1 pair:-mx-1 pair:flex-wrap pair:px-1"
      data-base-ui-swipe-ignore
      onKeyUp={showWhatTabReached}
    >
      {first}
      {chips.map(({ id, name, icon }) => (
        <Button
          key={id}
          variant="secondary"
          size="pill"
          {...(value !== undefined && { "aria-pressed": id === value })}
          onClick={() => {
            onPress(id)
          }}
          className="text-sm whitespace-nowrap aria-pressed:bg-primary aria-pressed:text-primary-foreground"
        >
          {icon && <Icon name={icon} />}
          <span className="truncate">{name}</span>
        </Button>
      ))}
      {children}
    </div>
  )
}
