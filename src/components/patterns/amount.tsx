"use client"

import { cva } from "class-variance-authority"
import { usePreferences } from "@/components/preferences/preferences"
import { fit } from "@/components/text/fit"
import { formatAmount, type Paise } from "@/shared/money"

export interface AmountProps {
  value: Paise
  size?: "figure" | "wallet" | "title" | "sum" | "tile" | "row" | "small" | "note"
  /** What the money does. `moved` stays the owner's, `muted` matters less than what is beside it. */
  tone?: "plain" | "in" | "out" | "moved" | "muted"
  /** `auto` writes a minus below zero and a plus for what comes in, `always` a plus or a minus. */
  sign?: "auto" | "always" | "never"
}

const amount = cva("whitespace-nowrap", {
  variants: {
    size: {
      figure: "font-display text-4xl",
      wallet: "font-display text-3xl",
      title: "font-display text-3xl",
      sum: "font-display text-2xl",
      // The tile has the font, as its other values are words.
      tile: "",
      row: "text-base tabular-nums",
      small: "text-sm tabular-nums",
      note: "text-xs tabular-nums",
    },
    tone: {
      plain: "",
      in: "",
      out: "",
      moved: "text-muted-foreground",
      muted: "text-muted-foreground",
    },
  },
  compoundVariants: [{ size: "row", tone: ["plain", "in", "out"], className: "font-medium" }],
})

function direction({ value, tone, sign }: Required<Omit<AmountProps, "size">>, hidden: boolean) {
  if (sign === "never") return ""
  if (!hidden && value === 0) return ""
  if (!hidden && value < 0) return "−"
  if (tone === "in") return "+"
  if (tone === "out") return sign === "always" ? "−" : ""
  return sign === "always" && !hidden ? "+" : ""
}

/** The only way money is drawn. */
export function Amount({ value, size = "row", tone = "plain", sign = "auto" }: AmountProps) {
  const { hidden, sign: currency, grouping } = usePreferences()

  const before = direction({ value, tone, sign }, hidden) + currency
  // Always four dots, so that they do not tell how large the sum is.
  const digits = hidden ? "••••" : formatAmount(Math.abs(value), { sign: "", grouping })
  const isLead = size === "figure" || size === "wallet" || size === "title"
  const drawn =
    isLead || size === "sum" ? (
      <>
        {before && <span className="mr-[0.06em] font-sans text-[0.7em] font-normal">{before}</span>}
        {digits}
      </>
    ) : (
      before + digits
    )
  // A long sum is drawn smaller, never cut or broken over two lines. A page has 20 on each side, and
  // a box in it 16 more. What is narrower says so with `room`.
  const room = `var(--room, ${isLead ? "100vw - 40px" : "100vw - 72px"})`

  return (
    <span className={amount({ size, tone })} style={{ fontSize: fit(size, before + digits, room) }}>
      {hidden ? (
        <>
          <span aria-hidden>{drawn}</span>
          <span className="sr-only">hidden</span>
        </>
      ) : (
        drawn
      )}
    </span>
  )
}
