import * as z from "zod"
import { type DateKey, dateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { SeenEntry } from "./entry"
import type { MoneyMonth } from "./money-month"
import type { MonthTotals } from "./month-totals"

export const monthInput = z.object({
  /** Any day of the month. Without one it is this month. */
  start: dateKey.optional(),
})

/** How many of the largest expenses come with a month. */
export const mostBiggest = 3

/** Where a month went. */
export interface MonthView {
  today: DateKey
  month: MoneyMonth
  /** The first days of the months beside it. Null where there is nothing to see. */
  before: DateKey | null
  after: DateKey | null
  /** Nothing is known of the days before it. */
  trackingSince: DateKey | null
  /** Up to today. */
  totals: MonthTotals
  usualDay: Paise | null
  /** The month before, up to the same day. Null unless it was tracked from its first day. */
  lastMonth: Pick<MonthTotals, "spending" | "byCategory"> | null
  /** The largest expenses, the largest first. */
  biggest: readonly SeenEntry[]
}

export const historyInput = z.object({
  months: z.coerce.number().int().min(1).max(12).default(6),
})

export interface HistoryMonth extends MoneyMonth {
  /** What moved, up to today. Null where nothing is known yet. */
  flows: Pick<MonthTotals, "income" | "spending" | "toLoans"> | null
}

/** The last months, with this one. */
export interface MoneyHistory {
  today: DateKey
  months: readonly HistoryMonth[]
  /**
   * What each account and person had, closed ones too: before the first month, and then at the end
   * of each one, the last of which is now. Null for as long as it was not known.
   */
  balances: readonly { accountId: string; ends: readonly (Paise | null)[] }[]
}
