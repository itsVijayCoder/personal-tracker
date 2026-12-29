import type {
  AccountType,
  Category,
  StoredAccount,
  StoredCheck,
  StoredCorrection,
  StoredEntry,
  StoredGoal,
  StoredStatement,
  StoredWords,
} from "@/modules/money/domain"
import type { StoredDecision } from "@/modules/decisions/domain"
import type { StoredItem, StoredSettlement, StoredUse } from "@/modules/timeline/domain"
import type { StoredSettings } from "./stored"

/** Every record of the owner, as it is stored. */
export interface OwnRows {
  accountTypes: AccountType
  accounts: StoredAccount
  categories: Category
  categoryWords: StoredWords
  settings: StoredSettings
  balanceChecks: StoredCheck
  goals: StoredGoal
  goalCorrections: StoredCorrection
  items: StoredItem
  transactions: StoredEntry
  settlements: StoredSettlement
  usage: StoredUse
  cardStatements: StoredStatement
  decisions: StoredDecision
}
export type OwnTable = keyof OwnRows

/**
 * What a full copy has, a table before those that point to it. How somebody signs in, what can be
 * undone and what the app only counts with are left out. A test wants every table of the database to
 * be in here or among those.
 */
export const ownTables = [
  "accountTypes",
  "accounts",
  "categories",
  "categoryWords",
  "settings",
  "balanceChecks",
  "goals",
  "goalCorrections",
  "items",
  "transactions",
  "settlements",
  "usage",
  "cardStatements",
  "decisions",
] as const satisfies readonly OwnTable[]

/** All rows of these tables, from one state of the data. */
export type Copy<T extends OwnTable = OwnTable> = { [K in T]: readonly OwnRows[K][] }

/** One request answers with this many rows, so that none of them is large or slow. */
export const rowsOnPage = 400

export interface CopyPage<T extends OwnTable = OwnTable> {
  /** The state that the rows are of. Every page of one copy has the same. */
  revision: number
  rows: readonly OwnRows[T][]
  /** Where the next page of this table goes on. Null at its end. */
  next: string | null
}
