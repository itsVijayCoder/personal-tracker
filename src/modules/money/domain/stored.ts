import type { Stored } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { BalanceCheck } from "./balance"
import type { BehaviourId } from "./behaviours"
import type { CardStatement } from "./bill-days"
import type { AccountColour } from "./colours"
import type { Entry } from "./entry"
import type { Goal } from "./goals"
import type { ListIcon } from "./icons"

/* The rows of the lists that a person owns, as they are stored. */

interface Named extends Stored {
  name: string
  /** What tells it from the others, see `nameKey`. The database compares this one. */
  nameKey: string
  /** Its place in the list, from 0. */
  position: number
}

/** A name, an icon and one of the behaviours. */
export interface AccountType extends Named {
  icon: ListIcon
  behaviour: BehaviourId
  /** Notes and coins: what is moved there was withdrawn. */
  cash: boolean
}

/** An account of your own, or a person. What a loan costs and is paid with is in its item. */
export interface StoredAccount extends Named {
  holder: "me" | "person"
  /** Null for a person. */
  typeId: string | null
  /** That of its type. The database holds the two together, so that neither changes alone. */
  behaviour: BehaviourId | null
  colour: AccountColour
  counts: boolean
  /** Null while it is in use. */
  closedAt: number | null
  statementDay: number | null
  dueDay: number | null
  limit: Paise | null
  /** The account that usually pays a card. */
  paidFromId: string | null
}

/** The categories that the code knows by name. A person may call them something else. */
export type StarterKey =
  | "house"
  | "food"
  | "groceries"
  | "bills"
  | "subscriptions"
  | "shopping"
  | "travel"
  | "fun"
  | "health"
  | "other"
  | "salary"
  | "freelance"
  | "bonus"
  | "interest"
  | "gift"
  | "sold"
  | "other-income"

export interface Category extends Named {
  kind: "out" | "in"
  /** The main category that a smaller one is inside. */
  parentId: string | null
  /** Null for a smaller one, which has the icon of its main one. */
  icon: ListIcon | null
  hidden: boolean
  /** Of a month. Null for none, and for income and a smaller one, which have none. */
  budget: Paise | null
  /** Null for one of your own. */
  starter: StarterKey | null
}

/** Words of a note that a correction has taught, and the category they stand for. */
export interface StoredWords extends Stored {
  kind: Category["kind"]
  words: string
  categoryId: string
}

export interface StoredCheck extends BalanceCheck, Stored {
  /** How far the figure was from what the app had worked out. */
  gap: Paise
}

export interface StoredStatement extends CardStatement, Stored {
  /** Nothing uses it any more. */
  transactionId: string | null
}

export interface StoredGoal extends Named, Omit<Goal, "id" | "name"> {}

/** What changes what a goal holds, and is no entry. */
export interface StoredCorrection extends Stored {
  goalId: string
  /** Signed, and never nothing. */
  amount: Paise
  date: DateKey
  /** The check of an account that it came from. */
  balanceCheckId: string | null
  /** Made because an account became something else, see `keepGoals`. */
  keeps: boolean
  /** The entry that took this much more out of the goal than it held, see `ShortOfGoal`. */
  transactionId: string | null
}

/** An entry as it is stored. */
export interface StoredEntry extends Entry, Stored {
  /**
   * The moment from which it moves what is open with a person the way that it does. Null when nobody
   * is in it, or when it is older than this column.
   */
  personSince: number | null
  /** Made on a device without a connection, so that it cannot be stored twice. */
  clientId: string | null
}
