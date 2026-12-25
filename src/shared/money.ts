import * as z from "zod"
import { invariant } from "./invariant"

/** An amount in paise. Always a whole number, below zero for what is owed. */
export type Paise = number
export const paise: z.ZodType<Paise> = z.int()

export interface AmountStyle {
  sign: "₹" | "Rs" | "$" | "€" | ""
  grouping: "indian" | "western"
}

export function rupees(amount: number): Paise {
  const whole = Math.round(amount * 100)
  invariant(Number.isSafeInteger(whole), "an amount that is not a number of paise")
  return whole
}

const grouped = {
  indian: new Intl.NumberFormat("en-IN"),
  western: new Intl.NumberFormat("en-US"),
} satisfies Record<AmountStyle["grouping"], Intl.NumberFormat>

export function formatAmount(amount: Paise, style: AmountStyle): string {
  invariant(Number.isSafeInteger(amount), "an amount with a part of a paisa")
  const size = Math.abs(amount)
  const part = size % 100
  const whole = grouped[style.grouping].format((size - part) / 100)
  const point = part === 0 ? "" : `.${String(part).padStart(2, "0")}`
  return `${amount < 0 ? "−" : ""}${style.sign}${whole}${point}`
}
