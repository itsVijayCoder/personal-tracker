"use client"

import { type RefObject, useEffect, useRef, useState } from "react"
import { usePreferences } from "@/components/preferences/preferences"
import type { Paise } from "@/shared/money"
import { Amount, type AmountProps } from "./amount"

/** Goes from the sum that is drawn to the new one, fast at first. In whole rupees until the end. */
function useCount(value: Paise, place: RefObject<Element | null>): Paise {
  const [drawn, setDrawn] = useState(value)
  const last = useRef(value)

  useEffect(() => {
    const from = last.current
    if (from === value || place.current === null) return
    // The time is a token, and 0 in calm movement. A class puts it where a script can read it.
    const length = parseFloat(getComputedStyle(place.current).transitionDuration) * 1000
    let began: number | undefined
    let frame = requestAnimationFrame(function step(now) {
      began ??= now
      const part = length === 0 ? 1 : Math.min((now - began) / length, 1)
      const way = 1 - (1 - part) ** 4
      last.current = part === 1 ? value : Math.round((from + (value - from) * way) / 100) * 100
      setDrawn(last.current)
      if (part < 1) frame = requestAnimationFrame(step)
    })
    return () => {
      cancelAnimationFrame(frame)
    }
  }, [value, place])

  return drawn
}

/** The lead figure of a screen. Counts to a new value, so that the eye sees that it changed. */
export function AnimatedAmount({ value, ...props }: Omit<AmountProps, "size">) {
  const { hidden } = usePreferences()
  const place = useRef<HTMLSpanElement>(null)
  const drawn = useCount(value, place)

  return (
    <span ref={place} className="[transition:none_var(--time-count)]">
      {hidden ? (
        <Amount value={value} size="figure" {...props} />
      ) : (
        <>
          <span aria-hidden>
            <Amount value={drawn} size="figure" {...props} />
          </span>
          <span className="sr-only">
            <Amount value={value} {...props} />
          </span>
        </>
      )}
    </span>
  )
}
