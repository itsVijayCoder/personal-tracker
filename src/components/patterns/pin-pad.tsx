"use client"

import { useRef, useState } from "react"
import { Icon } from "./icon"
import { type GridKey, KeyGrid } from "./key-grid"

type PinKey = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "back"

const keys: readonly (GridKey<PinKey> | null)[] = [
  { key: "1" },
  { key: "2" },
  { key: "3" },
  { key: "4" },
  { key: "5" },
  { key: "6" },
  { key: "7" },
  { key: "8" },
  { key: "9" },
  null,
  { key: "0" },
  { key: "back", face: <Icon name="backspace" />, label: "Delete", quiet: true },
]

const fromKeyboard = (key: string) =>
  key === "Backspace" ? "back" : /^\d$/.test(key) ? (key as PinKey) : undefined

interface PinPadProps {
  length: number
  /** Gets the digits once. The pad then waits for `tries`, or to be taken away. */
  onComplete: (pin: string) => void
  /** How many tries are left after a wrong one. */
  tries?: number
}

function message(tries: number | undefined) {
  if (tries === undefined) return "Enter your MPIN"
  if (tries === 0) return "MPIN is off on this phone. Use your fingerprint."
  return `Wrong MPIN. ${tries} ${tries === 1 ? "try" : "tries"} left.`
}

/** A new number of tries is the answer to the last MPIN, so the pad starts again. */
export function PinPad(props: PinPadProps) {
  return <Attempt key={props.tries} {...props} />
}

/**
 * The digits stay in here. They are never in the page and never in a field, where a browser could
 * keep them or suggest them.
 */
function Attempt({ length, onComplete, tries }: PinPadProps) {
  const pin = useRef("")
  const [count, setCount] = useState(0)
  const wrong = tries !== undefined

  return (
    <div className="mx-auto max-w-80 text-center text-on-sky">
      <div aria-hidden className={`flex h-4 justify-center gap-4 ${wrong ? "animate-shake" : ""}`}>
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
        className={`min-h-10.5 pt-2 text-sm ${wrong ? "font-semibold text-wrong-on-sky" : ""}`}
      >
        {message(tries)}
        <span className="sr-only">
          {" "}
          {count} of {length} digits
        </span>
      </p>
      <KeyGrid
        look="sky"
        keys={keys}
        disabled={tries === 0}
        fromKeyboard={fromKeyboard}
        onKey={(key) => {
          if (pin.current.length === length) return
          pin.current = key === "back" ? pin.current.slice(0, -1) : pin.current + key
          setCount(pin.current.length)
          if (pin.current.length === length) onComplete(pin.current)
        }}
      />
    </div>
  )
}
