import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core"
import type { AnyRows } from "@/shared/commit"
import { settings } from "./schema/settings"

export type StoredTable = SQLiteTable & Record<keyof AnyRows[string], SQLiteColumn>

/** Every table that a use case may change through `commit`, by the name it has in a `Change`. */
export const tables = { settings } satisfies Record<string, StoredTable>

export type Rows = { [T in keyof typeof tables]: (typeof tables)[T]["$inferSelect"] }
