"use client"

import { Icon } from "./icon"
import { type GridKey, KeyGrid } from "./key-grid"

type Digit = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9"
export type KeypadKey = Digit | "." | "+" | "-" | "÷" | "×" | "back"

const keys: readonly GridKey<KeypadKey | "00">[] = [
  { key: "1" },
  { key: "2" },
  { key: "3" },
  { key: "back", face: <Icon name="backspace" />, label: "Delete last", quiet: true },
  { key: "4" },
  { key: "5" },
  { key: "6" },
  { key: "÷", label: "Divide", quiet: true },
  { key: "7" },
  { key: "8" },
  { key: "9" },
  { key: "-", face: "−", label: "Take away", quiet: true },
  { key: ".", label: "Point", quiet: true },
  { key: "0" },
  { key: "00" },
  { key: "+", label: "Add", quiet: true },
]

const others: Record<string, KeypadKey> = {
  "+": "+",
  "-": "-",
  "/": "÷",
  "÷": "÷",
  "*": "×",
  x: "×",
  "×": "×",
  ".": ".",
  ",": ".",
  Backspace: "back",
}
const fromKeyboard = (key: string) => (/^\d$/.test(key) ? (key as Digit) : others[key])

/** Writes an amount, and sums with amounts. */
export function Keypad({ onKey }: { onKey: (key: KeypadKey) => void }) {
  return (
    <KeyGrid
      look="keypad"
      keys={keys}
      fromKeyboard={fromKeyboard}
      onKey={(key) => {
        if (key !== "00") onKey(key)
        else for (const zero of ["0", "0"] as const) onKey(zero)
      }}
    />
  )
}
