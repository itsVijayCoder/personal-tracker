import { mkdirSync, mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { expect, it } from "vitest"
import { emptyDatabase } from "./database"

function databaseIn(state: string, name = "made-up.sqlite") {
  const folder = join(state, "v3/d1/miniflare-D1DatabaseObject")
  mkdirSync(folder, { recursive: true })
  return new DatabaseSync(join(folder, name))
}

it("empties every table of ours, whichever points to which, and keeps the list of migrations", async () => {
  const state = mkdtempSync(join(tmpdir(), "state-"))
  const database = databaseIn(state)
  database.exec(`
    CREATE TABLE accounts (id TEXT PRIMARY KEY);
    CREATE TABLE entries (id TEXT PRIMARY KEY, account TEXT REFERENCES accounts (id));
    CREATE TABLE d1_migrations (name TEXT);
    INSERT INTO accounts VALUES ('a');
    INSERT INTO entries VALUES ('e', 'a');
    INSERT INTO d1_migrations VALUES ('0001');
  `)
  await emptyDatabase(state)
  const count = (table: string) => database.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n
  expect([count("accounts"), count("entries"), count("d1_migrations")]).toEqual([0, 0, 1])
})

it("puts back the rows that the migrations wrote", async () => {
  const state = mkdtempSync(join(tmpdir(), "state-"))
  const database = databaseIn(state)
  database.exec(readFileSync("migrations/0000_first_tables.sql", "utf8"))
  database.exec('UPDATE data_state SET revision = 9; UPDATE settings SET look = \'{"sky":"sea"}\'')
  await emptyDatabase(state)
  const row = (table: string) => database.prepare(`SELECT * FROM ${table}`).get()
  expect(row("data_state")).toMatchObject({ id: "data_state", revision: 0 })
  expect(row("settings")).toMatchObject({ id: "settings", look: "{}" })
})

it("leaves the notes of the local runtime alone", async () => {
  const state = mkdtempSync(join(tmpdir(), "state-"))
  const notes = databaseIn(state, "metadata.sqlite")
  notes.exec("CREATE TABLE objects (id TEXT); INSERT INTO objects VALUES ('a')")
  await emptyDatabase(state)
  expect(notes.prepare("SELECT count(*) AS n FROM objects").get()?.n).toBe(1)
})

it("has nothing to do before the app has opened its database", async () => {
  await expect(emptyDatabase(mkdtempSync(join(tmpdir(), "state-")))).resolves.toBeUndefined()
})
