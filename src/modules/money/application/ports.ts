import type { StoredSettings } from "@/modules/settings/domain"
import type { StoredItem } from "@/modules/timeline/domain"
import type { AccountType, Category, StoredAccount, StoredCheck } from "../domain"

/** Every row behind the lists, from one moment. The lists are in the order of their owner. */
export interface StoredLists {
  types: AccountType[]
  /** Of your own and of people, closed ones too. */
  accounts: StoredAccount[]
  categories: Category[]
  /** The last one of each account. */
  checks: StoredCheck[]
  /** Active and ended, the latest first. */
  items: StoredItem[]
  settings: StoredSettings
}

export interface MoneyReader {
  lists: () => Promise<StoredLists>
  /** Whether the lists to start with were written, or anything else is there. */
  hasLists: () => Promise<boolean>
}
