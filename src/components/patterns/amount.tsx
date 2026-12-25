"use client"

import { cva } from "class-variance-authority"
import { usePreferences } from "@/components/preferences/preferences"
import { formatAmount, type Paise } from "@/shared/money"

export interface AmountProps {
  value: Paise
  size?: "figure" | "title" | "row" | "note"
  /** What the money does. `moved` stays the owner's, `muted` matters less than what is beside it. */
  tone?: "plain" | "in" | "out" | "moved" | "muted"
  /** `auto` writes a minus below zero and a plus for what comes in, `always` a plus or a minus. */
  sign?: "auto" | "always" | "never"
}

const amount = cva("whitespace-nowrap", {
  variants: {
    size: {
      figure: "font-display text-4xl",
      title: "font-display text-3xl",
      row: "text-base tabular-nums",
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

const large = { figure: "var(--text-4xl)", title: "var(--text-3xl)" }

/** How wide a text of the display font is at most, in em. */
const widthOf = (text: string) => text.length * 0.45 + text.replaceAll(/[^\d•]/g, "").length * 0.15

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
  const drawn =
    size === "figure" || size === "title" ? (
      <>
        {before && <span className="mr-[0.06em] font-sans text-[0.7em] font-normal">{before}</span>}
        {digits}
      </>
    ) : (
      before + digits
    )
  // A long sum is drawn smaller, never cut or broken over two lines. A page has 20 on each side.
  const fontSize =
    size in large
      ? `min(${large[size as keyof typeof large]}, (100vw - 40px) / ${widthOf(before + digits)})`
      : undefined

  return (
    <span className={amount({ size, tone })} style={{ fontSize }}>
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
