"use client"

import type { CSSProperties, ReactNode } from "react"
import { usePreferences } from "@/components/preferences/preferences"
import { type AmountStyle, formatAmount, type Paise } from "@/shared/money"

interface AmountDisplayProps {
  /** What was typed: a number that may not be finished, or a sum such as "570+120". */
  written: string
  /** What it comes to. Null when it comes to nothing that can be known. */
  amount: Paise | null
  onEnter: () => void
  /** What the amount will do. */
  children?: ReactNode
  /** Why it could not be saved. Stands in the place of what it will do. */
  wrong?: string | undefined
  /** It was not typed here, and amounts are not to be seen. */
  isHidden?: boolean
}

const signs: Record<string, string> = { "+": "+", "-": "−", "×": "×", "÷": "÷" }

/** A number as far as it is typed, so that "570." keeps its point. */
function numberAsTyped(typed: string, grouping: AmountStyle["grouping"]): string {
  const [whole, part] = typed.split(".")
  const start = formatAmount(Number(whole) * 100, { sign: "", grouping })
  return part === undefined ? start : `${start}.${part}`
}

/** At most this wide, in em of the display font. */
const widthOf = (digits: string, sign: string) =>
  Array.from(digits).reduce((sum, one) => sum + (/\d/.test(one) ? 0.6 : 0.3), 0) + sign.length * 0.5

/** The amount that is being typed, with the sum it comes from and what it will do beside it. */
export function AmountDisplay({
  written,
  amount,
  onEnter,
  children,
  wrong,
  isHidden = false,
}: AmountDisplayProps) {
  const { sign, grouping } = usePreferences()
  const isSum = !isHidden && /[-+×÷]/.test(written)
  const digits = isHidden
    ? "••••"
    : !isSum
      ? numberAsTyped(written, grouping)
      : amount === null
        ? "–"
        : formatAmount(amount, { sign: "", grouping })
  const sum = written.replaceAll(/[\d.]+|[-+×÷]/g, (part) =>
    part in signs ? ` ${signs[part]} ` : numberAsTyped(part, grouping),
  )
  return (
    <div className="@container flex min-h-14.5 items-center justify-between gap-3 short:min-h-12.5">
      <div
        role="textbox"
        aria-readonly
        aria-label="Amount"
        aria-live="polite"
        tabIndex={0}
        onKeyDown={({ key, repeat }) => {
          if (key === "Enter" && !repeat) onEnter()
        }}
        // A long amount gets smaller, as it leaves the other half of the row to what it will do.
        style={{ "--room": `calc(54cqi / ${widthOf(digits, sign)})` } as CSSProperties}
        className={`shrink-0 rounded-sm font-display text-[length:min(3.125rem,var(--room))] leading-[1.12] font-[640] tracking-[-0.035em] whitespace-nowrap short:text-[length:min(2.75rem,var(--room))] ${written === "" ? "text-muted-foreground opacity-75" : ""}`}
      >
        {sign && (
          <span className="mr-[0.08em] font-sans text-[0.62em] font-medium tracking-normal">
            {sign}
          </span>
        )}
        <span aria-hidden={isHidden}>{digits}</span>
        {isHidden && <span className="sr-only">hidden</span>}
      </div>
      <div className="min-w-0 text-right text-balance">
        {isSum && <p className="text-sm leading-tight font-semibold">{sum.trim()}</p>}
        <p role="status" className="text-xs leading-tight font-medium text-muted-foreground">
          {wrong === undefined && children}
        </p>
        <p role="alert" className="text-xs leading-tight font-semibold text-destructive">
          {wrong}
        </p>
      </div>
    </div>
  )
}
