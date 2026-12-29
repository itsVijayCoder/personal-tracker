"use client"

import { type ReactNode, useEffect, useId, useRef } from "react"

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

/** The one of them that is drawn. A phone and a computer have their own. */
const openerOf = (panel: string, space: string) =>
  Array.from(
    document.querySelectorAll<HTMLElement>(`[data-panel="${panel}"][aria-controls="${space}"]`),
  ).find((opener) => opener.checkVisibility())

/** Moves what scrolls around it no further than it takes to see all of it. */
const reveal = (element: Element) => {
  element.scrollIntoView({ block: "nearest" })
}

/** Where somebody goes on in a panel: at what is chosen, or at the first thing there. */
const startOf = (panel: HTMLElement) =>
  panel.querySelector<HTMLElement>("[aria-pressed=true], [aria-checked=true]") ??
  panel.querySelector<HTMLElement>("button, [role=radio], [role=switch]")

/**
 * Whoever opens a panel keeps the focus, and whoever was in one goes back to its chip. Either way
 * what has the focus is in sight, and nothing moves for another reason.
 */
function useFocusInSight(open: string | undefined, space: string) {
  const place = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  /** The panel that went away with the focus in it. */
  const left = useRef<string>(undefined)

  // Later than the layout, as a list in the panel first goes to where it starts.
  useEffect(() => {
    if (open === undefined) {
      const chip = left.current && openerOf(left.current, space)
      if (!chip) return
      chip.focus({ preventScroll: true })
      reveal(chip)
      return
    }
    if (place.current === null || panel.current === null) return
    reveal(place.current)
    const on = document.activeElement
    // A finger may leave the focus with the sheet or the page, and there it can stay.
    if (on === null || on.contains(place.current)) return
    reveal(on)
    const { top } = place.current.getBoundingClientRect()
    reveal(place.current)
    // Nothing had to move back, so there is room for both.
    if (place.current.getBoundingClientRect().top === top) return
    const start = startOf(panel.current)
    if (start === null) return
    start.focus({ preventScroll: true })
    reveal(start)
  }, [open, space])

  /** Where the space stands in the form, however far that is scrolled. */
  const stood = useRef<number>(undefined)
  useEffect(() => {
    const stands = place.current?.offsetTop
    const on = document.activeElement
    // What comes into the form above a panel takes it along, with whoever is in it.
    if (stands !== stood.current && on !== null && panel.current?.contains(on) === true) reveal(on)
    stood.current = stands
  })

  const hold = (element: HTMLDivElement) => {
    panel.current = element
    // While it is still there. A moment later nobody knows where the focus was.
    return () => {
      left.current = element.contains(document.activeElement) ? open : undefined
    }
  }
  return { place, hold }
}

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
  const { place, hold } = useFocusInSight(chosen?.id, space)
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
      <div
        ref={place}
        id={space}
        className="grid h-51 shrink-0 grid-rows-[minmax(0,1fr)] short:h-48"
      >
        {/* Out of sight it still hears the keys of a computer. */}
        <div className={`[grid-area:1/1] ${chosen ? "invisible" : ""}`}>{rest}</div>
        {chosen && (
          <div
            key={chosen.id}
            ref={hold}
            // Wider than the space by the line around what has the focus.
            className="-m-1 min-h-0 scroll-p-1 overflow-y-auto p-1 [scrollbar-width:none] [grid-area:1/1]"
          >
            {chosen.content(close)}
          </div>
        )}
      </div>
    </>
  )
}
