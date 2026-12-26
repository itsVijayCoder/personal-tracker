import type { StoredSettings } from "@/modules/settings/domain"
import type { StoredItem } from "@/modules/timeline/domain"
import type { Committer } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import type {
  AccountType,
  Category,
  EntrySum,
  OftenBought,
  StoredAccount,
  StoredCheck,
  StoredEntry,
  StoredStatement,
  StoredWords,
} from "../domain"

/** Every row behind the lists, from one moment. The lists are in the order of their owner. */
export interface StoredLists {
  types: AccountType[]
  /** Of your own and of people, closed ones too. */
  accounts: StoredAccount[]
  categories: Category[]
  /** The last one of each account. */
  checks: StoredCheck[]
  /** The last bill of each card. */
  statements: StoredStatement[]
  /** What came after the last check of each account, up to today. Not of loans. */
  sums: EntrySum[]
  /** The entries of loans since the day of their last check, up to today, one by one. */
  loanEntries: StoredEntry[]
  /** How many entries are in each category that has any. The count stops at `manyUses`. */
  entryUses: { categoryId: string; entries: number }[]
  /** The accounts that have more behind them than what they were made with. */
  usedIds: string[]
  /** Active and ended, the latest first. */
  items: StoredItem[]
  /** What corrections have taught, the oldest first. */
  words: StoredWords[]
  settings: StoredSettings
}

export interface MoneyReader {
  lists: (today: DateKey) => Promise<StoredLists>
  /** The same, with one entry from the same moment. Null when it is not there. */
  listsAndEntry: (
    today: DateKey,
    entryId: string,
  ) => Promise<{ stored: StoredLists; entry: StoredEntry | null }>
  entry: (id: string) => Promise<StoredEntry | null>
  /** Which entries are in some categories. There can be thousands. */
  entriesIn: (categoryIds: readonly string[]) => Promise<{ id: string; categoryId: string }[]>
  /** Expenses that a category still offers and one of your accounts paid, the newest first. */
  boughtSince: (from: DateKey, today: DateKey) => Promise<OftenBought[]>
  /** Whether the lists to start with were written, or anything else is there. */
  hasLists: () => Promise<boolean>
}

export interface MoneyRows {
  accountTypes: AccountType
  accounts: StoredAccount
  categories: Category
  categoryWords: StoredWords
  balanceChecks: StoredCheck
  cardStatements: StoredStatement
  items: StoredItem
  transactions: StoredEntry
  settings: StoredSettings
}

export interface MoneyPorts {
  money: Pick<MoneyReader, "lists">
  commit: Committer<MoneyRows>
}
