"use client"

import { cn } from "cn"
import { type ReactNode, useEffect, useRef } from "react"

/** The clear sky, whichever way the month looks: a warm one would give away a tight week. */
const clearSky = "bg-linear-to-b from-sky-top to-sky-bottom"

interface SkyScreenProps {
  title: string
  /** A few words above the title, such as which step this is. */
  above?: ReactNode
  note?: ReactNode
  /** The flat line of a month that is not shown. */
  horizon?: boolean
  /** From 900, one narrow column in the middle instead of a title at the edge. */
  column?: boolean
  children?: ReactNode
  /** What a thumb reaches: the main button, or the keys. */
  foot: ReactNode
}

/** A whole screen before the app: the lock, sign-in and set-up. A new title takes the focus. */
export function SkyScreen({
  title,
  above,
  note,
  horizon = false,
  column = false,
  children,
  foot,
}: SkyScreenProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [title])

  return (
    <div
      className={cn(
        "relative min-h-dvh pt-[calc(26px+var(--safe-top))] pr-[calc(24px+var(--safe-right))] pb-[calc(14px+var(--safe-bottom))] pl-[calc(24px+var(--safe-left))] text-on-sky [--ring:var(--on-sky)]",
        clearSky,
      )}
    >
      <title>{`${title} · Personal tracker`}</title>
      {horizon && (
        <div
          aria-hidden
          // Not where a low screen has the button.
          className="mark absolute inset-x-0 top-71 h-[2.5px] bg-on-sky max-h-160:hidden"
        />
      )}
      <div
        className={cn(
          "flex min-h-[calc(100dvh-40px-var(--safe-top)-var(--safe-bottom))] flex-col gap-6",
          column && "wide:mx-auto wide:max-w-85",
        )}
      >
        <header>
          {above !== undefined && <p className="mb-1.5 text-sm font-semibold">{above}</p>}
          <h1
            ref={heading}
            tabIndex={-1}
            className="font-display text-[2.75rem] leading-[1.04] font-[640] tracking-[-0.035em] wrap-anywhere outline-none"
          >
            {title}
          </h1>
          {note !== undefined && <p className="mt-1.5 text-[1rem]">{note}</p>}
        </header>
        {children}
        <div className={cn("mx-auto mt-auto w-full max-w-85", column && "wide:mt-0")}>{foot}</div>
      </div>
    </div>
  )
}

/** Hides whatever is on the screen behind the sky, at once. Going away, it fades. */
export function SkyCover({ on }: { on: boolean }) {
  return (
    <div
      aria-hidden
      data-slot="sky-cover"
      className={cn(
        "mark pointer-events-none fixed inset-0 z-40",
        clearSky,
        !on &&
          "invisible opacity-0 transition-[opacity,visibility] duration-(--time-content) ease-out",
      )}
    />
  )
}
