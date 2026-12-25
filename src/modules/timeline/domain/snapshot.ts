import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Account, BalanceCheck, CardBill, Entry, MonthStart } from "@/modules/money/domain"
import type { ItemState } from "./item"

/** An account as it stands today. */
export interface AccountState {
  account: Account
  /** Signed: what is owed is below zero. */
  balance: Paise
  /** What the balance counts from. */
  check: BalanceCheck
  /** The entries of a loan since then, as its interest depends on their days. None for others. */
  entries: readonly Entry[]
}

export interface MoneySettings {
  cushion: Paise
  /** Whether card bills are paid from the money there is now, or from the next salary. */
  cardsPaidFrom: "now" | "next"
  monthStart: MonthStart
}

/** Where the main income stands. */
export interface MainIncomeState {
  /** Its next open date, tomorrow or later. Null when none is left. */
  payday: DateKey | null
  /** Its first open date that has come, today included. Null when nothing is waited for. */
  late: DateKey | null
}

/** Every fact that the figures of Home rest on. The server and the browser work with the same one. */
export interface MoneySnapshot {
  today: DateKey
  accounts: readonly AccountState[]
  items: readonly ItemState[]
  /** The bills of each card, oldest first, as `cardBills` gives them. */
  bills: readonly CardBill[]
  settings: MoneySettings
  /** What was spent today without the bills and subscriptions, refunds not taken off. */
  everydayToday: Paise
  /** The part of it that lowered safe to spend, so that today's share does not shrink by it. */
  loweredToday: Paise
  /** Null when no item is marked as the main income. */
  mainIncome: MainIncomeState | null
}
