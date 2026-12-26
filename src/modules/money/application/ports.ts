import type { StoredSettings } from "@/modules/settings/domain"
import type { StoredItem } from "@/modules/timeline/domain"
import type { Committer } from "@/shared/commit"
import type { AccountType, Category, StoredAccount, StoredCheck, StoredStatement } from "../domain"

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
  /** The accounts that have more behind them than what they were made with. */
  usedIds: string[]
  /** Active and ended, the latest first. */
  items: StoredItem[]
  settings: StoredSettings
}

export interface MoneyReader {
  lists: () => Promise<StoredLists>
  /** Whether the lists to start with were written, or anything else is there. */
  hasLists: () => Promise<boolean>
}

export interface MoneyRows {
  accountTypes: AccountType
  accounts: StoredAccount
  categories: Category
  balanceChecks: StoredCheck
  cardStatements: StoredStatement
  items: StoredItem
  settings: StoredSettings
}

export interface MoneyPorts {
  money: Pick<MoneyReader, "lists">
  commit: Committer<MoneyRows>
}
