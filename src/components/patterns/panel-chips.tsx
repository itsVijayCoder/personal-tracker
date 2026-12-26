"use client"

import { type ReactNode, useId, useRef } from "react"

interface Panel<Id extends string> {
  id: Id
  label: string
  value: string
  /** How much of the line its chip takes, beside the others. */
  width: number
  content: (close: () => void) => ReactNode
}

interface PanelChipsProps<Id extends string> {
  panels: readonly Panel<Id>[]
  open: Id | null
  onOpen: (id: Id | null) => void
  /** What is in the space below while nothing is open. It keeps hearing the keyboard. */
  rest: ReactNode
}

/**
 * Chips that each say one thing about an entry, and one space below them in which it is chosen. The
 * space is as high as the keypad that rests there, so opening something never moves anything.
 */
export function PanelChips<Id extends string>({ panels, open, onOpen, rest }: PanelChipsProps<Id>) {
  const place = useId()
  const chips = useRef<HTMLDivElement>(null)
  const chosen = panels.find(({ id }) => id === open)
  const close = () => {
    onOpen(null)
  }
  return (
    <>
      <div ref={chips} className="mt-1.25 mb-2 flex shrink-0 flex-wrap gap-1.75">
        {panels.map(({ id, label, value, width }) => (
          <button
            key={id}
            type="button"
            data-panel={id}
            aria-expanded={id === open}
            aria-controls={place}
            onClick={() => {
              onOpen(id === open ? null : id)
            }}
            style={{ flexGrow: width }}
            className="press min-h-12 min-w-[5.25rem] basis-0 rounded-[14px] border-[1.5px] border-border px-2.5 py-1 text-left ring-foreground aria-expanded:border-foreground aria-expanded:ring-[0.5px]"
          >
            <span className="block truncate text-2xs leading-tight text-muted-foreground">
              {label}
            </span>{" "}
            <span className="block truncate text-sm leading-tight font-semibold">{value}</span>
          </button>
        ))}
      </div>
      <div id={place} className="grid h-51 shrink-0 short:h-48">
        {/* Out of sight it still hears the keys of a computer. */}
        <div className={`[grid-area:1/1] ${chosen ? "invisible" : ""}`}>{rest}</div>
        {chosen && (
          <div
            key={chosen.id}
            // However it closes, whoever was in it goes on at its chip.
            ref={(panel) => () => {
              if (panel?.contains(document.activeElement) !== true) return
              chips.current
                ?.querySelector<HTMLElement>(`[data-panel="${chosen.id}"]`)
                ?.focus({ preventScroll: true })
            }}
            className="min-h-0 overflow-y-auto [scrollbar-width:none] [grid-area:1/1]"
          >
            {chosen.content(close)}
          </div>
        )}
      </div>
    </>
  )
}
