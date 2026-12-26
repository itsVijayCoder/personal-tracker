import * as z from "zod"
import { formatAmount, type Paise, rupees } from "@/shared/money"

/** What an amount that somebody types can be, both included. */
export const amountLimits = { least: rupees(1), most: rupees(1_00_00_000) } as const

const inWords = (limit: Paise) => formatAmount(limit, { sign: "₹", grouping: "indian" })
export const tooMuch = `Use ${inWords(amountLimits.most)} or less.`

/** An amount within the limits. `missing` is the sentence for no amount at all. */
export const amountInput = (missing: string) =>
  z
    .int(missing)
    .min(amountLimits.least, `Use ${inWords(amountLimits.least)} or more.`)
    .max(amountLimits.most, tooMuch)
