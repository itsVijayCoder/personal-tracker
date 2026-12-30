import * as z from "zod"
import { formatAmount, type Paise, rupees } from "@/shared/money"

/** What an amount that somebody types can be, both included. */
export const amountLimits = { least: rupees(1), most: rupees(1_00_00_000) } as const

const inWords = (limit: Paise) => formatAmount(limit, { sign: "₹", grouping: "indian" })
/** What to do about an amount outside of them. */
export const amountAdvice = {
  "too-little": `Use ${inWords(amountLimits.least)} or more`,
  "too-much": `Use ${inWords(amountLimits.most)} or less`,
} as const
export const tooMuch = `${amountAdvice["too-much"]}.`

/** An amount within the limits. `missing` is the sentence for no amount at all. */
export const amountInput = (missing: string) =>
  z
    .int(missing)
    .min(amountLimits.least, `${amountAdvice["too-little"]}.`)
    .max(amountLimits.most, tooMuch)

/** What the app works out can be less than anybody may type: the last paise of a loan or of a bill. */
export const amountLeft = (missing: string) =>
  z
    .int(missing)
    .min(1, { error: `${amountAdvice["too-little"]}.`, abort: true })
    .max(amountLimits.most, tooMuch)

/** What is there or owed, and that can be nothing. */
export const zeroOrMore = z
  .int("Enter an amount, or 0.")
  .min(0, "Enter an amount, or 0.")
  .max(amountLimits.most, tooMuch)
