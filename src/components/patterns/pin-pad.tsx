"use client"

import { type ReactNode, useRef, useState } from "react"
import { Icon } from "./icon"
import { type GridKey, KeyGrid } from "./key-grid"

type PinKey = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "back" | "other"

const digits = (["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const).map((key) => ({ key }))
const back: GridKey<PinKey> = {
  key: "back",
  face: <Icon name="backspace" />,
  label: "Delete",
  quiet: true,
}

const fromKeyboard = (key: string) =>
  key === "Backspace" ? "back" : /^\d$/.test(key) ? (key as PinKey) : undefined

interface PinPadProps {
  length: number
  /** Gets the digits once. The pad then waits for another `attempt`, or to be taken away. */
  onComplete: (pin: string) => void
  /** Which entry this is. Every answer gives another number, and the pad starts again. */
  attempt?: number
  /** What to enter. */
  ask?: string
  /** What was wrong with the last entry, in place of `ask`. */
  wrong?: string
  /** No entry counts any more. */
  off?: boolean
  /** Another way in, beside the zero. It also works when the pad is off. */
  other?: { face: ReactNode; label: string; onPress: () => void }
}

/**
 * The digits stay in here. They are never in the page and never in a field, where a browser could
 * keep them or suggest them.
 */
export function PinPad({
  length,
  onComplete,
  attempt = 0,
  ask = "Enter your MPIN",
  wrong,
  off = false,
  other,
}: PinPadProps) {
  const entry = useRef({ attempt, pin: "" })
  // Belongs to one attempt, so another one shows an empty pad without being told.
  const [shown, setShown] = useState({ attempt, count: 0 })
  const count = shown.attempt === attempt ? shown.count : 0
  const full = count === length

  const enter = (key: Exclude<PinKey, "other">) => {
    const before = entry.current.attempt === attempt ? entry.current.pin : ""
    if (before.length === length) return
    const pin = key === "back" ? before.slice(0, -1) : before + key
    entry.current = { attempt, pin }
    setShown({ attempt, count: pin.length })
    if (pin.length === length) onComplete(pin)
  }

  return (
    <div className="mx-auto max-w-80 text-center text-on-sky">
      <div
        key={attempt}
        aria-hidden
        className={`flex h-4 justify-center gap-4 ${wrong === undefined ? "" : "animate-shake"}`}
      >
        {Array.from({ length }, (_, index) => (
          <span
            key={index}
            data-filled={index < count || undefined}
            className="mark size-3.5 rounded-full border-2 border-current data-filled:bg-current"
          />
        ))}
      </div>
      <p
        role="status"
        className={`min-h-10.5 pt-2 text-sm ${wrong !== undefined && !full ? "font-semibold text-wrong-on-sky" : ""}`}
      >
        {full ? "Checking…" : (wrong ?? ask)}
        <span className="sr-only">
          {" "}
          {count} of {length} digits
        </span>
      </p>
      <KeyGrid<PinKey>
        look="sky"
        keys={[
          ...digits,
          other
            ? { key: "other", face: other.face, label: other.label, quiet: true, always: true }
            : null,
          { key: "0" },
          back,
        ]}
        disabled={off}
        fromKeyboard={fromKeyboard}
        onKey={(key) => {
          if (key === "other") other?.onPress()
          else enter(key)
        }}
      />
    </div>
  )
}
