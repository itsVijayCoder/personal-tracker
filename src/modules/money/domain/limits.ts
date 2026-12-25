import { rupees } from "@/shared/money"

/** What an amount that somebody types can be, both included. */
export const amountLimits = { least: rupees(1), most: rupees(1_00_00_000) } as const
