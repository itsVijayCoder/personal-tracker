import { and, eq, gt, sql } from "drizzle-orm"
import type { Database } from "@/platform/database/open"
import { prepareBatch } from "@/platform/database/prepare-batch"
import { grants } from "@/platform/database/schema/access"
import { stateQuery, theState } from "@/platform/database/state"
import { tables } from "@/platform/database/tables"
import { invariant } from "@/shared/invariant"
import type { ExportReader } from "../application"
import { type OwnTable, ownTables, rowsOnPage } from "../domain"

/** One batch reads the permission, the revision and the rows, so that they are of one moment. */
export function makeExportReader(database: Database): ExportReader {
  const permission = database
    .select({ id: grants.id })
    .from(grants)
    .where(
      and(
        eq(grants.id, sql.placeholder("grantId")),
        eq(grants.kind, "export"),
        gt(grants.expiresAt, sql.placeholder("now")),
      ),
    )
  const pageOf = (name: OwnTable) => {
    const table = tables[name]
    return prepareBatch(database, [
      stateQuery(database),
      permission,
      database
        .select()
        .from(table)
        .where(gt(table.id, sql.placeholder("after")))
        .orderBy(table.id)
        .limit(rowsOnPage),
    ])
  }
  const pages = new Map(ownTables.map((name) => [name, pageOf(name)]))
  return {
    async page(table, asked) {
      const read = pages.get(table)
      invariant(read !== undefined, `no page of ${table}`)
      const [states, [allowed], rows] = await read({ ...asked })
      return { revision: theState(states).revision, isAllowed: allowed !== undefined, rows }
    },
  }
}
