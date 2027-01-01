import type { Stored } from "@/shared/commit"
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
  /**
   * Of what is planned once to pay back what is open with a person: the moment at which its amount
   * was said. Null for anything else. Where the figures are worked out, `amount` is what is left of it.
   */
  since: number | null
}

/** What says on which days an item happens. */
export type Dated = Pick<Item, "rule" | "startsOn" | "endsOn" | "trialEnds">

/** An item as it is stored. */
export interface StoredItem extends Item, Stored {
  /**
   * No date of an ended one is open any more: a payment of a loan that was closed, or what was planned
   * with a person until somebody skipped it or said another amount.
   */
  status: "active" | "ended"
  /** When what was planned with a person ended. What was paid by then stays of it. Null for the rest. */
  until: number | null
  /** Whether to ask if a subscription is used. */
  tracksUse: boolean
  cancelUrl: string | null
  /** The yearly rate of a loan, on its payment only, in hundredths of a percent. Null if unknown. */
  rateBps: number | null
  /** Made on a device without a connection, so that it cannot be stored twice. */
  clientId: string | null
}

const ofLoans: Item["label"] = "loan"
/** Whether it is the one that says what a loan costs each month, when, and who pays. */
export const isLoanPayment = ({ label }: Pick<Item, "label">): boolean => label === ofLoans

/** What became of one date of an item. A date without a settlement is open. */
export interface Settlement {
  itemId: string
  /** The day it was due, not the day it was paid. */
  date: DateKey
  /** A reopened one is open again, and only a person can settle it. */
  result: "paid" | "skipped" | "reopened"
  transactionId: string | null
}

/** A settlement as it is stored, once for each item and date. */
export interface StoredSettlement extends Settlement, Stored {
  /** Every date before it was settled for good when this was stored, so nobody has to look there. */
  pastSettled: boolean
}

/** How often a subscription was used in one week. A week without a row is not known. */
export interface StoredUse extends Stored {
  itemId: string
  /** Its Monday. */
  weekOf: DateKey
  count: number
}

/** The uses of one week, as a screen gets them. */
export type WeekOfUse = Pick<StoredUse, "weekOf" | "count" | "version">

const goesOn = ({ item }: ItemState) => Number(item.endsOn === null)

/** The payments of a loan, the last one that began first. One that goes on is after one that ended. */
export const paymentsOf = (items: readonly ItemState[], loanId: string): readonly ItemState[] =>
  items
    .filter(({ item, ended }) => !ended && isLoanPayment(item) && item.toAccountId === loanId)
    .toSorted(
      (one, other) =>
        other.item.startsOn.localeCompare(one.item.startsOn) || goesOn(other) - goesOn(one),
    )

/** What a screen needs to change an item. No figure rests on it. */
export interface ItemDetails extends Pick<StoredItem, "version" | "tracksUse" | "cancelUrl"> {
  /** Those of the last weeks, whatever its price was then. The latest first. */
  uses: readonly WeekOfUse[]
}

export interface ItemState {
  item: Item
  settlements: readonly Settlement[]
  /**
   * The payment of a loan that somebody ended. It has no day any more, and is here only as long as the
   * real entry can take the place of one that was assumed.
   */
  ended?: boolean
  /**
   * A date before this one is settled, unless a settlement says that it was opened again. Left out
   * when the settlements are all there are.
   */
  openFrom?: DateKey
}
