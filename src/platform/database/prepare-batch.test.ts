import { env } from "cloudflare:workers"
import { eq, sql } from "drizzle-orm"
import { expect, it, vi } from "vitest"
import { openDatabase } from "./open"
import { prepareBatch } from "./prepare-batch"
import { changes, dataState } from "./schema/commit"
import { settings } from "./schema/settings"

const database = openDatabase(env)
const read = prepareBatch(database, [
  database
    .select({ generation: dataState.generation })
    .from(dataState)
    .where(eq(dataState.revision, sql.placeholder("revision"))),
  database
    .select({ zone: settings.timeZone, look: settings.look })
    .from(settings)
    .where(eq(settings.id, sql.placeholder("id"))),
])

it("answers in the order of its statements, each time with the values of that time", async () => {
  expect(await read({ revision: 0, id: "settings" })).toEqual([
    [{ generation: 0 }],
    [{ zone: "Asia/Kolkata", look: {} }],
  ])
  expect(await read({ revision: 1, id: "settings" })).toMatchObject([[], [{ look: {} }]])
  expect(await read({ revision: null, id: "other" })).toEqual([[], []])
})

it("sends them as one batch", async () => {
  const batch = vi.spyOn(env.DB, "batch")
  await read({ revision: 0, id: "settings" })
  expect(batch).toHaveBeenCalledOnce()
  batch.mockRestore()
})

it("turns a value into what its column stores", async () => {
  await env.DB.prepare(
    "INSERT INTO changes (id, label, list, undone) VALUES ('a', 'A', '[]', 1), ('b', 'B', '[]', 0)",
  ).run()
  const byUndone = prepareBatch(database, [
    database
      .select({ id: changes.id })
      .from(changes)
      .where(eq(changes.undone, sql.placeholder("undone"))),
  ])
  expect(await byUndone({ undone: true })).toEqual([[{ id: "a" }]])
})

it("fails when a value was forgotten, instead of finding nothing", async () => {
  await expect(read({ id: "settings" })).rejects.toThrow("revision")
})
