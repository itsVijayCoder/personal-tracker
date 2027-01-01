import * as z from "zod"
import { id } from "@/shared/id"
import { type DateKey, dateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { SeenEntry } from "./entry"
import type { DayBalance } from "./history"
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

/** Whether a month was seen from its first day. Else more can have moved than anybody knows. */
export const isWholeMonth = (
  { start }: Pick<MoneyMonth, "start">,
  trackingSince: DateKey | null,
): boolean => trackingSince !== null && trackingSince <= start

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

/** How many months one account and one category look back on, with this one. */
export const monthsOfOne = 6
/** The entries of an account are not counted any further. */
export const manyEntries = 1000

/** One account over the last months, with this one. */
export interface AccountView {
  today: DateKey
  months: readonly MoneyMonth[]
  /** The days on which it became something else, from the last one before these months to today. */
  balances: readonly DayBalance[]
  /** All there are, up to `manyEntries`. */
  entries: number
}

/** What a main category came to in a month, up to today. */
export interface CategoryMonth extends MoneyMonth {
  /** Expenses less refunds, or what came in. Null where nothing is known yet. */
  amount: Paise | null
  /** On itself and on its smaller ones, the largest first. */
  parts: MonthTotals["byCategory"][number]["parts"]
  largestBill: Paise
  entries: number
}

/** Without a month it is about the last ones. An older one brings those that end with it. */
export const categoryAsked = z.object({ id, month: dateKey.optional() })

export interface CategoryView {
  today: DateKey
  /** The main category. A smaller one leads to the one that it is in. */
  categoryId: string
  /** Nothing is known of the days before it. */
  trackingSince: DateKey | null
  months: readonly CategoryMonth[]
}
