import { asc, desc, eq, getTableColumns, sql } from "drizzle-orm"
import type { Database } from "@/platform/database/open"
import {
  accounts,
  accountTypes,
  balanceChecks,
  categories,
  items,
} from "@/platform/database/schema/money"
import { settings } from "@/platform/database/schema/settings"
import { invariant } from "@/shared/invariant"
import type { MoneyReader } from "../application"

/** The id of the check that counts for an account: about the latest day, entered last. */
const lastCheck = sql`(
  SELECT id FROM ${balanceChecks} AS seen WHERE seen.account_id = ${accounts.id}
  ORDER BY seen.date DESC, seen.checked_at DESC LIMIT 1
)`

export const makeMoneyReader = (database: Database): MoneyReader => ({
  lists: async () => {
    const [types, own, all, checks, planned, [row]] = await database.batch([
      database.select().from(accountTypes).orderBy(asc(accountTypes.position), accountTypes.id),
      database.select().from(accounts).orderBy(asc(accounts.position), accounts.id),
      database.select().from(categories).orderBy(asc(categories.position), categories.id),
      database
        .select(getTableColumns(balanceChecks))
        .from(accounts)
        .innerJoin(balanceChecks, eq(balanceChecks.id, lastCheck)),
      database.select().from(items).orderBy(desc(items.startsOn), items.id),
      database.select().from(settings),
    ])
    invariant(row !== undefined, "a database without its first rows")
    return { types, accounts: own, categories: all, checks, items: planned, settings: row }
  },
  hasLists: async () =>
    (await database.select({ id: accountTypes.id }).from(accountTypes).limit(1)).length > 0,
})
