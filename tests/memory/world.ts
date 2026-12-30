import type { Rows } from "../../src/platform/database/tables"
import type { Committer } from "../../src/shared/commit"
import { settingsRow } from "../fixtures/settings"
import { type MemoryStore, memoryStore } from "./store"

/* Every table in memory. It loads in a browser too, so a screen can be tested with what is behind it. */

export type Start = { [T in keyof Rows]?: readonly Rows[T][] }

export interface World {
  commit: Committer<Rows>
  rows: <T extends keyof Rows>(table: T) => Promise<Rows[T][]>
  revision: () => Promise<number>
}

export const openMemory = (start: Start): World & { memory: MemoryStore<Rows> } => {
  const tables = {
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
    categoryWords: [],
    balanceChecks: [],
    cardStatements: [],
    goals: [],
    goalCorrections: [],
    items: [],
    transactions: [],
    settlements: [],
    usage: [],
    decisions: [],
    ...start,
  }
  const memory = memoryStore<Rows>(
    tables,
    { settlements: [["itemId", "date"], ["transactionId"]] },
    {
      settlements: { itemId: "items" },
      transactions: { itemId: "items" },
      usage: { itemId: "items" },
    },
  )
  return {
    memory,
    commit: memory,
    rows: (table) => Promise.resolve(memory.rows(table)),
    revision: () => Promise.resolve(memory.revision()),
  }
}
