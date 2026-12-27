import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"

/** Expense, income, refund and transfer. The kind gives the direction, never the sign of the amount. */
export type EntryKind = "out" | "in" | "back" | "move"

export interface Entry {
  id: string
  kind: EntryKind
  /** Where the money leaves, or where it arrives for `in` and `back`. */
  accountId: string
  /** Where a transfer arrives. Null for everything else. */
  toAccountId: string | null
  amount: Paise
  date: DateKey
  /** When it was typed, even offline. */
  enteredAt: number
  note: string
  categoryId: string | null
  goalId: string | null
  itemId: string | null
  /** The app took it for paid, nobody said so. */
  assumed: boolean
  /** The figure checked on the same day included it already, for `accountId`. */
  beforeCheck: boolean
  /** The same for `toAccountId`. */
  toBeforeCheck: boolean
  /** A card charge that the shop sent too late for the bill of its day. */
  nextBill: boolean
  /**
   * For what reaches a card: it pays only the bills of a later statement day than this. Null when it
   * can be for any.
   */
  paysAfter: DateKey | null
}

/** An entry in the version that somebody has on the screen. */
export type SeenEntry = Entry & { version: number }
