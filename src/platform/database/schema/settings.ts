import { sql } from "drizzle-orm"
import { check, integer, sqliteTable, text } from "drizzle-orm/sqlite-core"
import type { LockAfter } from "@/modules/access/domain"
import { storedColumns } from "./columns"
import { accounts } from "./money"

const choices = () => text({ mode: "json" }).$type<Record<string, unknown>>().notNull().default({})

/**
 * One row, which the migration writes. A setting that a rule uses has a column of its own. One that
 * only changes how things are drawn is in `look` or `layout`. What was never chosen is not stored.
 */
export const settings = sqliteTable(
  "settings",
  {
    ...storedColumns,
    timeZone: text("time_zone").notNull().default("Asia/Kolkata"),
    lockAfter: integer("lock_after").$type<LockAfter>().notNull().default(1),
    payAccountId: text("pay_account_id").references(() => accounts.id),
    incomeAccountId: text("income_account_id").references(() => accounts.id),
    look: choices(),
    layout: choices(),
  },
  (table) => [
    check("settings_one_row", sql`${table.id} = 'settings'`),
    check("settings_look_object", sql`json_type(${table.look}) = 'object'`),
    check("settings_layout_object", sql`json_type(${table.layout}) = 'object'`),
  ],
)
