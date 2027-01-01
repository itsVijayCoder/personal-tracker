import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core"
import type { AnyRows } from "@/shared/commit"
import { devices, grants, owner, passkeys, pins, recoveryCodes } from "./schema/access"
import { decisions } from "./schema/decisions"
import {
  accountTypes,
  accounts,
  balanceChecks,
  cardStatements,
  categories,
  categoryWords,
  goalCorrections,
  goals,
  items,
  settlements,
  transactions,
  usage,
} from "./schema/money"
import { settings } from "./schema/settings"

export type StoredTable = SQLiteTable & Record<keyof AnyRows[string], SQLiteColumn>

/** Every table that a use case may change through `commit`, by the name it has in a `Change`. */
export const tables = {
  settings,
  owner,
  passkeys,
  devices,
  grants,
  pins,
  recoveryCodes,
  accountTypes,
  accounts,
  categories,
  categoryWords,
  balanceChecks,
  cardStatements,
  goals,
  goalCorrections,
  items,
  transactions,
  settlements,
  usage,
  decisions,
} satisfies Record<string, StoredTable>

export type Rows = { [T in keyof typeof tables]: (typeof tables)[T]["$inferSelect"] }
