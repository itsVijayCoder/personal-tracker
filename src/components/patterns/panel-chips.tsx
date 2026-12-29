"use client"

import { type ReactNode, useId } from "react"

interface Panel<Id extends string> {
  id: Id
  label: string
  value: string
  /** How much of the line its chip takes, beside the others. */
  width: number
  /**
   * `phone` and `everywhere` say where something else opens it, so that it needs no chip there. That
   * carries `opens`, and gets the focus back.
   */
  opensElsewhere?: "phone" | "everywhere"
  content: (close: () => void) => ReactNode
}

interface PanelChipsProps<Id extends string> {
  panels: readonly Panel<Id>[]
  open: Id | null
  onOpen: (id: Id | null) => void
  /** What is in the space below while nothing is open. It keeps hearing the keyboard. */
  rest: ReactNode
  /** What stands between the chips and the space. */
  children?: ReactNode
  /** The id of the space, for what opens a panel from elsewhere. */
  id?: string
}

/** What a button carries that opens a panel. */
export const opens = (panel: string, { space, open }: { space: string; open: string | null }) => ({
  "data-panel": panel,
  "aria-expanded": panel === open,
  "aria-controls": space,
})

const openersOf = (panel: string, space: string) =>
  Array.from(
    document.querySelectorAll<HTMLElement>(`[data-panel="${panel}"][aria-controls="${space}"]`),
  )

/**
 * Chips that each say one thing about an entry, and one space below them in which it is chosen. The
 * space is as high as the keypad that rests there, so opening something never moves anything.
 */
export function PanelChips<Id extends string>({
  panels,
  open,
  onOpen,
  rest,
  children,
  id: given,
}: PanelChipsProps<Id>) {
  const own = useId()
  const space = given ?? own
  const chips = panels.filter(({ opensElsewhere }) => opensElsewhere !== "everywhere")
  const isEmptyOnPhone = chips.every(({ opensElsewhere }) => opensElsewhere === "phone")
  const chosen = panels.find(({ id }) => id === open)
  const close = () => {
    onOpen(null)
  }
  return (
    <>
      <div
        className={`mt-1.25 mb-2 flex shrink-0 flex-wrap gap-1.75 ${isEmptyOnPhone ? "max-pair:hidden" : ""}`}
      >
        {chips.map(({ id, label, value, width }) => (
          <button
            key={id}
            type="button"
            {...opens(id, { space, open })}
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
      {children}
      <div id={space} className="grid h-51 shrink-0 short:h-48">
        {/* Out of sight it still hears the keys of a computer. */}
        <div className={`[grid-area:1/1] ${chosen ? "invisible" : ""}`}>{rest}</div>
        {chosen && (
          <div
            key={chosen.id}
            ref={(panel) => {
              // In a low window, or with large text, it can open out of sight.
              panel?.scrollIntoView({ block: "nearest" })
              // However it closes, whoever was in it goes on at its chip.
              return () => {
                const opener = openersOf(chosen.id, space).find((one) => one.checkVisibility())
                opener?.scrollIntoView({ block: "nearest", inline: "nearest" })
                if (panel?.contains(document.activeElement) !== true) return
                opener?.focus({ preventScroll: true })
              }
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
