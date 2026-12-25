import { env } from "cloudflare:workers"
import type { ChangeReader } from "../../src/modules/settings/application"
import { makeChangeReader } from "../../src/modules/settings/infrastructure"
import { committerFor } from "../../src/platform/database/commit"
import { openDatabase } from "../../src/platform/database/open"
import { changes } from "../../src/platform/database/schema/commit"
import { readState } from "../../src/platform/database/state"
import type { AnyRows, ChangeRecord, Committer } from "../../src/shared/commit"
import { memoryChangeReader } from "../memory/settings"
import { memoryStore } from "../memory/store"
import { createNotes, notes } from "../sample/notes-table"

/* The made-up table, once in the real database and once in memory, for tests of both. */

export type Note = typeof notes.$inferSelect

export interface Store {
  /** Also of the records themselves, as undo needs it. */
  commit: Committer<AnyRows>
  changes: ChangeReader
  notes: () => Promise<Note[]>
  records: () => Promise<ChangeRecord[]>
  revision: () => Promise<number>
}

const database = openDatabase(env)

export const inD1 = async (start: Note[]): Promise<Store> => {
  await env.DB.batch(
    [
      "DROP TABLE IF EXISTS notes",
      createNotes,
      "DELETE FROM changes",
      "DELETE FROM used_once",
      "UPDATE data_state SET revision = 0",
    ].map((sql) => env.DB.prepare(sql)),
  )
  for (const note of start) await database.insert(notes).values(note)
  return {
    commit: committerFor(database, { notes, changes }),
    changes: makeChangeReader(database),
    notes: () => database.select().from(notes).orderBy(notes.id),
    records: () => database.select().from(changes),
    revision: async () => (await readState(database)).revision,
  }
}

export const inMemory = (start: Note[]): Promise<Store> => {
  const store = memoryStore<{ notes: Note }>({ notes: start })
  return Promise.resolve({
    commit: store,
    changes: memoryChangeReader(store),
    notes: () => Promise.resolve(store.rows("notes").toSorted((a, b) => a.id.localeCompare(b.id))),
    records: () => Promise.resolve(store.records()),
    revision: () => Promise.resolve(store.revision()),
  })
}

export const note = (id: string, different: Partial<Note> = {}): Note => ({
  id,
  version: 1,
  updatedAt: 1,
  title: `Note ${id}`,
  done: false,
  ...different,
})
