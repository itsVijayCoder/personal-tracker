import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core"
import { storedColumns } from "../../src/platform/database/schema/columns"

/** The table of a made-up feature. */
export const notes = sqliteTable("notes", {
  ...storedColumns,
  title: text().notNull().unique(),
  done: integer({ mode: "boolean" }).notNull(),
})

export const createNotes = `
  CREATE TABLE notes (
    id TEXT PRIMARY KEY, version INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    title TEXT NOT NULL UNIQUE CHECK (length(title) > 0), done INTEGER NOT NULL
  )`
