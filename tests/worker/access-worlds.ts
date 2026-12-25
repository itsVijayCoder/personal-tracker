import { env } from "cloudflare:workers"
import type { AccessStore } from "../../src/modules/access/application"
import { makeAccessStore } from "../../src/modules/access/infrastructure"
import { makeCommitter } from "../../src/platform/database/commit"
import { openDatabase } from "../../src/platform/database/open"
import { readState } from "../../src/platform/database/state"
import { type Rows, tables } from "../../src/platform/database/tables"
import type { Committer } from "../../src/shared/commit"
import { settingsRow } from "../fixtures/settings"
import { memoryAccessStore } from "../memory/access"
import { memoryStore } from "../memory/store"

/* The tables of access, once in the real database and once in memory, for tests of both. */

type Start = { [T in keyof Rows]?: readonly Rows[T][] }

export interface AccessWorld {
  store: AccessStore
  commit: Committer<Rows>
  rows: <T extends keyof Rows>(table: T) => Promise<Rows[T][]>
  revision: () => Promise<number>
}

const database = openDatabase(env)

/** A table comes before the ones that point to it. */
const inOrder = [
  "owner",
  "passkeys",
  "devices",
  "pins",
  "recoveryCodes",
  "grants",
] as const satisfies (keyof Rows)[]

export const inD1 = async (start: Start): Promise<AccessWorld> => {
  await database.batch([
    database.update(tables.settings).set(settingsRow()),
    ...inOrder.toReversed().map((name) => database.delete(tables[name])),
  ])
  await env.DB.batch(
    ["DELETE FROM used_once", "UPDATE data_state SET revision = 0"].map((sql) =>
      env.DB.prepare(sql),
    ),
  )
  for (const name of inOrder) {
    for (const row of start[name] ?? []) await database.insert(tables[name]).values(row)
  }
  return {
    store: makeAccessStore(database),
    commit: makeCommitter(database),
    rows: async <T extends keyof Rows>(table: T) =>
      (await database.select().from(tables[table])) as Rows[T][],
    revision: async () => (await readState(database)).revision,
  }
}

export const inMemory = (start: Start): Promise<AccessWorld> => {
  const store = memoryStore<Rows>({
    settings: [settingsRow()],
    owner: [],
    passkeys: [],
    devices: [],
    grants: [],
    pins: [],
    recoveryCodes: [],
    ...start,
  })
  return Promise.resolve({
    store: memoryAccessStore(store),
    commit: store,
    rows: (table) => Promise.resolve(store.rows(table)),
    revision: () => Promise.resolve(store.revision()),
  })
}
