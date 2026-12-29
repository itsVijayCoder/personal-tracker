"use client"

import { usePreferences } from "@/components/preferences/preferences"

/** Names from tokens.css: an account keeps its own colour, the parts of one amount have six. */
const colours = {
  "account-ink": "bg-account-ink text-on-account",
  "account-blue": "bg-account-blue text-on-account",
  "account-steel": "bg-account-steel text-on-account",
  "account-indigo": "bg-account-indigo text-on-account",
  "account-teal": "bg-account-teal text-on-account",
  "account-violet": "bg-account-violet text-on-account",
  "account-plum": "bg-account-plum text-on-account",
  "account-clay": "bg-account-clay text-on-account",
  "part-1": "bg-part-1 text-on-part-1",
  "part-2": "bg-part-2 text-on-part-2",
  "part-3": "bg-part-3 text-on-part-3",
  "part-4": "bg-part-4 text-on-part-4",
  "part-5": "bg-part-5 text-on-part-5",
  "part-6": "bg-part-6 text-on-part-6",
}

type PartColour = keyof typeof colours

export interface Part {
  key: string
  label: string
  value: number
  colour: PartColour
}

/** The colour of a part beside its name, in a list or a key. */
export const PartKey = ({ colour }: { colour: PartColour }) => (
  <span aria-hidden className={`mark size-2.5 shrink-0 rounded-[3px] ${colours[colour]}`} />
)

/** Whole percents that make 100 together. What is lost by cutting goes to the largest remainders. */
function percents(values: readonly number[]): number[] {
  const sum = values.reduce((total, value) => total + value, 0)
  if (sum === 0) return values.map(() => 0)
  const exact = values.map((value) => (value / sum) * 100)
  const missing = 100 - exact.reduce((total, part) => total + Math.floor(part), 0)
  const first = exact
    .map((part, index) => ({ index, remainder: part % 1 }))
    .sort((a, b) => b.remainder - a.remainder)
    .slice(0, missing)
  return exact.map(
    (part, index) => Math.floor(part) + (first.some((lucky) => lucky.index === index) ? 1 : 0),
  )
}

interface SplitBarProps {
  parts: readonly Part[]
  label: string
  /** For the one bar that a page is about. */
  isTall?: boolean
}

/**
 * What one amount is made of. The parts are named beside it, so colour is not the only sign. While
 * amounts are hidden, only the shape is left.
 */
export function SplitBar({ parts, label, isTall = false }: SplitBarProps) {
  const { hidden } = usePreferences()
  const percent = percents(parts.map(({ value }) => Math.max(value, 0)))
  const drawn = parts.map((part, index) => ({ ...part, percent: percent[index] ?? 0 }))
  const inWords = drawn.map(({ label, value, percent }) =>
    hidden ? label : `${label} ${value > 0 && percent === 0 ? "less than 1" : percent}%`,
  )

  return (
    <div
      role="img"
      aria-label={`${label}: ${inWords.join(", ")}`}
      className={`mark flex gap-0.5 overflow-hidden rounded-[9px] ${isTall ? "min-h-8.5" : "min-h-7"}`}
    >
      {drawn
        .filter(({ value }) => value > 0)
        .map((part) => (
          <span
            key={part.key}
            className={`flex min-w-1 basis-0 items-center overflow-hidden rounded-xs text-xs font-semibold ${colours[part.colour]}`}
            style={{ flexGrow: part.value }}
          >
            {part.percent > 13 && !hidden && <span className="pl-2">{part.percent}%</span>}
          </span>
        ))}
    </div>
  )
}
