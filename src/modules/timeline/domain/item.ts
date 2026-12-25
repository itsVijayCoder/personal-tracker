import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"

/**
 * How often an item happens, counted from its first day. `day` is the day of the month that is
 * meant, so that a bill of the 31st which starts in February is back on the 31st in March.
 */
export type Rule =
  | { repeats: "once" }
  | { repeats: "week"; every: number }
  | { repeats: "month" | "year"; every: number; day: number }

/** An entry that repeats, or that happens once on a day to come. */
export interface Item {
  id: string
  /** Shared by an item and those that took its place when it was changed. */
  seriesId: string
  entryKind: "out" | "in" | "move"
  label: "bill" | "subscription" | "income" | "loan" | "move"
  accountId: string
  toAccountId: string | null
  goalId: string | null
  name: string
  amount: Paise
  categoryId: string | null
  rule: Rule
  startsOn: DateKey
  /** The last day on which it can happen. */
  endsOn: DateKey | null
  isMainIncome: boolean
  /** Nothing is charged before this day. */
  trialEnds: DateKey | null
}

/** What became of one date of an item. A date without a settlement is open. */
export interface Settlement {
  itemId: string
  /** The day it was due, not the day it was paid. */
  date: DateKey
  /** A reopened one is open again, and only a person can settle it. */
  result: "paid" | "skipped" | "reopened"
  transactionId: string | null
}

export interface ItemState {
  item: Item
  settlements: readonly Settlement[]
}
