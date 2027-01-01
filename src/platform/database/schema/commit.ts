import { sql } from "drizzle-orm"
import { check, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core"
import type { AnyRows, Change, Once } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import { storedColumns } from "./columns"

/** One row, which the migration writes. Every commit raises `revision` by one. */
export const dataState = sqliteTable(
  "data_state",
  {
    id: text().primaryKey(),
    /** Raised only by "Delete everything". */
    generation: integer().notNull().default(0),
    revision: integer().notNull().default(0),
  },
  (table) => [check("data_state_one_row", sql`${table.id} = 'data_state'`)],
)

/** What can be undone: each row before and after. Personal, so it is kept for a day only. */
export const changes = sqliteTable("changes", {
  ...storedColumns,
  label: text().notNull(),
  list: text({ mode: "json" }).$type<readonly Change<AnyRows>[]>().notNull(),
  undone: integer({ mode: "boolean" }).notNull().default(false),
  /** What the commit left. Null where it was stored before this was kept. */
  revision: integer(),
})

/**
 * Always empty. A commit puts a 0 in here when something has moved, which breaks the constraint and
 * with it the whole batch. The name of the constraint says what had moved.
 */
export const commitGuard = sqliteTable(
  "commit_guard",
  { sameRevision: integer("same_revision"), sameVersions: integer("same_versions") },
  (table) => [
    check("revision_moved", sql`${table.sameRevision} = 1`),
    check("version_moved", sql`${table.sameVersions} = 1`),
  ],
)

/**
 * The day and the revision at which a scheduled job found nothing to do. Until one of them is
 * another it would find nothing again.
 */
export const quietJobs = sqliteTable("quiet_jobs", {
  name: text().primaryKey(),
  revision: integer().notNull(),
  day: text().$type<DateKey>().notNull(),
})

/** What was used and may not be used again. `key` is a hash or an id, never a secret itself. */
export const usedOnce = sqliteTable(
  "used_once",
  {
    kind: text().$type<Once["kind"]>().notNull(),
    key: text().notNull(),
    usedAt: integer("used_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.kind, table.key] })],
)
