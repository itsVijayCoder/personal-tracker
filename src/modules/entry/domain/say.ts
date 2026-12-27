import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"

/** How a screen writes an amount and a day. */
export interface Say {
  amount: (amount: Paise) => string
  day: (date: DateKey) => string
}
