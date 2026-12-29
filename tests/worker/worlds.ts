import { env } from "cloudflare:workers"
import { getTableColumns } from "drizzle-orm"
import { makeCommitter } from "../../src/platform/database/commit"
import { openDatabase } from "../../src/platform/database/open"
import { readState } from "../../src/platform/database/state"
import { type Rows, tables } from "../../src/platform/database/tables"
import { settingsRow } from "../fixtures/settings"
import type { Start, World } from "../memory/world"

/* Every table in the real database, for tests that run there and in memory. */

export const database = openDatabase(env)

/** A table comes before the ones that point to it. The one row of settings is always there. */
const inOrder = [
  "owner",
  "passkeys",
  "devices",
  "pins",
  "recoveryCodes",
  "grants",
  "accountTypes",
  "accounts",
  "categories",
  "categoryWords",
  "balanceChecks",
  "goals",
  "goalCorrections",
  "items",
  "transactions",
  "settlements",
  "usage",
  "cardStatements",
  "decisions",
] as const satisfies (keyof Rows)[]

export const openD1 = async (start: Start): Promise<World> => {
  const [settings = settingsRow()] = start.settings ?? []
  await database.batch([
    database.update(tables.settings).set(settingsRow()),
    // Rows of one table can point to each other, and are then checked together at the end.
    database.run("PRAGMA defer_foreign_keys = ON"),
    ...inOrder.toReversed().map((name) => database.delete(tables[name])),
  ])
  await env.DB.batch(
    [
      "DELETE FROM used_once",
      "DELETE FROM changes",
      "DELETE FROM quiet_jobs",
      "UPDATE data_state SET revision = 0",
    ].map((sql) => env.DB.prepare(sql)),
  )
  const known: readonly string[] = ["settings", ...inOrder]
  const left = Object.keys(start).filter((name) => !known.includes(name))
  if (left.length > 0) throw new Error(`nothing fills ${left.join(", ")}`)
  for (const name of inOrder) {
    const rows = start[name] ?? []
    // One statement takes no more bound values, and one batch is much faster than each on its own.
    const inOne = Math.floor(90 / Object.keys(getTableColumns(tables[name])).length)
    const [first, ...rest] = Array.from({ length: Math.ceil(rows.length / inOne) }, (_, index) =>
      database.insert(tables[name]).values(rows.slice(index * inOne, (index + 1) * inOne)),
    )
    if (first !== undefined) await database.batch([first, ...rest])
  }
  await database.update(tables.settings).set(settings)
  return {
    commit: makeCommitter(database),
    rows: async <T extends keyof Rows>(table: T) =>
      (await database.select().from(tables[table])) as Rows[T][],
    revision: async () => (await readState(database)).revision,
  }
}
