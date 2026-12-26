import { asc, desc, eq, getTableColumns, or, sql } from "drizzle-orm"
import type { Database } from "@/platform/database/open"
import {
  accounts,
  accountTypes,
  balanceChecks,
  cardStatements,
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

const lastStatement = sql`(
  SELECT id FROM ${cardStatements} AS bill WHERE bill.account_id = ${accounts.id}
  ORDER BY bill.statement_date DESC LIMIT 1
)`

/** Whether an account has a second row in a table, where one came with the account itself. */
const hasMore = (table: typeof balanceChecks | typeof cardStatements) => sql`EXISTS (
  SELECT 1 FROM ${table} AS more WHERE more.account_id = ${accounts.id} LIMIT 1 OFFSET 1
)`

export const makeMoneyReader = (database: Database): MoneyReader => ({
  lists: async () => {
    const [types, own, all, checks, statements, used, planned, [row]] = await database.batch([
      database.select().from(accountTypes).orderBy(asc(accountTypes.position), accountTypes.id),
      database.select().from(accounts).orderBy(asc(accounts.position), accounts.id),
      database.select().from(categories).orderBy(asc(categories.position), categories.id),
      database
        .select(getTableColumns(balanceChecks))
        .from(accounts)
        .innerJoin(balanceChecks, eq(balanceChecks.id, lastCheck)),
      database
        .select(getTableColumns(cardStatements))
        .from(accounts)
        .innerJoin(cardStatements, eq(cardStatements.id, lastStatement)),
      database
        .select({ id: accounts.id })
        .from(accounts)
        .where(or(hasMore(balanceChecks), hasMore(cardStatements))),
      database.select().from(items).orderBy(desc(items.startsOn), items.id),
      database.select().from(settings),
    ])
    invariant(row !== undefined, "a database without its first rows")
    return {
      types,
      accounts: own,
      categories: all,
      checks,
      statements,
      usedIds: used.map(({ id }) => id),
      items: planned,
      settings: row,
    }
  },
  // Not the types, which can all be removed. "Other" always stays.
  hasLists: async () =>
    (await database.select({ id: categories.id }).from(categories).limit(1)).length > 0,
})
