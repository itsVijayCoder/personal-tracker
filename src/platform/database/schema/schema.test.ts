import { env } from "cloudflare:workers"
import { expect, it } from "vitest"

const run = (sql: string) => env.DB.prepare(sql).run()

it("keeps foreign keys on", async () => {
  await run("CREATE TABLE parents (id TEXT PRIMARY KEY)")
  await run("CREATE TABLE children (parent TEXT REFERENCES parents (id))")
  await expect(run("INSERT INTO children VALUES ('nobody')")).rejects.toThrow(/FOREIGN KEY/)
})

it("starts with one row of settings and one of state", async () => {
  const settings = await env.DB.prepare("SELECT id, version, look, layout FROM settings").all()
  expect(settings.results).toEqual([{ id: "settings", version: 0, look: "{}", layout: "{}" }])
  const state = await env.DB.prepare("SELECT * FROM data_state").all()
  expect(state.results).toEqual([{ id: "data_state", generation: 0, revision: 0 }])
})

it.each(["settings", "data_state"])("refuses a second row of %s", async (table) => {
  await expect(run(`INSERT INTO ${table} (id) VALUES ('second')`)).rejects.toThrow(/CHECK/)
  await expect(run(`INSERT INTO ${table} (id) VALUES ('${table}')`)).rejects.toThrow(/UNIQUE/)
})

it.each(["look", "layout"])("refuses a %s that could not be read again", async (column) => {
  await expect(run(`UPDATE settings SET ${column} = '{"theme":'`)).rejects.toThrow(/malformed JSON/)
  await expect(run(`UPDATE settings SET ${column} = '[]'`)).rejects.toThrow(/CHECK/)
})
