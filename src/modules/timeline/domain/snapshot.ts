import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Account, BalanceCheck, CardFacts, Entry, MonthStart } from "@/modules/money/domain"
import type { ItemDetails, ItemState } from "./item"
import type { Payment, Plan } from "./paying-back"

/** An account as it stands today. */
export interface AccountState {
  account: Account
  /** Signed: what is owed is below zero. */
  balance: Paise
  /** What the balance counts from. */
  check: BalanceCheck
  /** The entries of a loan since then, as its interest depends on their days. None for others. */
  entries: readonly Entry[]
  closed: boolean
}

export interface MoneySettings {
  cushion: Paise
  /** Whether card bills are paid from the money there is now, or from the next salary. */
  cardsPaidFrom: "now" | "next"
  monthStart: MonthStart
}

/** As the spec sets them, until there is a screen on which they are chosen. */
export const startSettings: MoneySettings = {
  cushion: 10_000_00,
  cardsPaidFrom: "now",
  monthStart: "payday",
}

/** Where the main income stands. */
export interface MainIncomeState {
  /** Its next open date, tomorrow or later. Null when none is left. */
  payday: DateKey | null
  /** Its first open date that has come, today included. Null when nothing is waited for. */
  late: DateKey | null
}

/** A date of an item, or the bill of a card by its statement day. */
export const waitKey = (id: string, date: DateKey): string => `${id} ${date}`

/** Every fact that the figures of Home rest on. The server and the browser work with the same one. */
export interface MoneySnapshot {
  today: DateKey
  accounts: readonly AccountState[]
  items: readonly ItemState[]
  /** What was planned to pay somebody back, also what ended since, and the payments of that time. */
  plans: readonly Plan[]
  payments: readonly Payment[]
  /** Of each item, by its id. One that was only just added on this device has none. */
  details: Readonly<Partial<Record<string, ItemDetails>>>
  /** What the bills of each card are worked out from, by `cardBills`. */
  cards: readonly CardFacts[]
  /**
   * The payments of the last weeks that the app took for made, of items and of card bills. Those of
   * bills are what the facts of the cards say.
   */
  assumed: readonly Entry[]
  settings: MoneySettings
  /** What each account paid today, without bills and subscriptions. Refunds are not taken off. */
  everydayToday: Readonly<Record<string, Paise>>
  /**
   * The day on which somebody said that something has not happened yet, by `waitKey`. What was only
   * just said on this device is left out. Null when the row was never changed: a transfer to a card
   * was opened by the app then, and nobody was asked.
   */
  waitsSince: Readonly<Partial<Record<string, DateKey | null>>>
  /** Null when no item is marked as the main income. */
  mainIncome: MainIncomeState | null
}
