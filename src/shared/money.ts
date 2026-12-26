import * as z from "zod"
import { invariant } from "./invariant"

/** An amount in paise. Always a whole number, below zero for what is owed. */
export type Paise = number
export const paise: z.ZodType<Paise> = z.int()

/** The ways to write an amount. An empty sign is none. */
export const signs = ["₹", "Rs", "$", "€", ""] as const
export const groupings = ["indian", "western"] as const
export interface AmountStyle {
  sign: (typeof signs)[number]
  grouping: (typeof groupings)[number]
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

const plain = /^\d{0,13}(\.\d{0,2})?$/
const withCommas = /^\d{1,3}(,\d{2,3})*,\d{3}(\.\d{0,2})?$/

/** What somebody typed as an amount, or null when it is not clearly one. */
export function readAmount(text: string): Paise | null {
  const typed = text.replace(/^\s*(₹|Rs|\$|€)?\s*|\s+$/g, "")
  if (!/\d/.test(typed) || !(plain.test(typed) || withCommas.test(typed))) return null
  const [whole = "", part = ""] = typed.replaceAll(",", "").split(".")
  return whole.length > 13 ? null : Number(whole) * 100 + Number(part.padEnd(2, "0"))
}
