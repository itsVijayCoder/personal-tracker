import { env } from "cloudflare:workers"
import { makeCommitter } from "../../src/platform/database/commit"
import { openDatabase } from "../../src/platform/database/open"
import { readState } from "../../src/platform/database/state"
import { type Rows, tables } from "../../src/platform/database/tables"
import type { Committer } from "../../src/shared/commit"
import { settingsRow } from "../fixtures/settings"
import { type MemoryStore, memoryStore } from "../memory/store"

/* Every table, once in the real database and once in memory, for tests of both. */

type Start = { [T in keyof Rows]?: readonly Rows[T][] }

export interface World {
  commit: Committer<Rows>
  rows: <T extends keyof Rows>(table: T) => Promise<Rows[T][]>
  revision: () => Promise<number>
}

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
  "balanceChecks",
  "cardStatements",
  "items",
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
    ["DELETE FROM used_once", "DELETE FROM changes", "UPDATE data_state SET revision = 0"].map(
      (sql) => env.DB.prepare(sql),
    ),
  )
  for (const name of inOrder) {
    for (const row of start[name] ?? []) await database.insert(tables[name]).values(row)
  }
  await database.update(tables.settings).set(settings)
  return {
    commit: makeCommitter(database),
    rows: async <T extends keyof Rows>(table: T) =>
      (await database.select().from(tables[table])) as Rows[T][],
    revision: async () => (await readState(database)).revision,
  }
}

export const openMemory = (start: Start): World & { memory: MemoryStore<Rows> } => {
  const memory = memoryStore<Rows>({
    settings: [settingsRow()],
    owner: [],
    passkeys: [],
    devices: [],
    grants: [],
    pins: [],
    recoveryCodes: [],
    accountTypes: [],
    accounts: [],
    categories: [],
    balanceChecks: [],
    cardStatements: [],
    items: [],
    ...start,
  })
  return {
    memory,
    commit: memory,
    rows: (table) => Promise.resolve(memory.rows(table)),
    revision: () => Promise.resolve(memory.revision()),
  }
}
