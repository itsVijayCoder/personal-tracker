import { env } from "cloudflare:workers"
import { expect, it } from "vitest"
import { openDatabase } from "./open"
import { readState } from "./state"

const read = () => readState(openDatabase(env))

it("reads the revision, the generation and the time zone", async () => {
  await env.DB.prepare("UPDATE data_state SET revision = 7, generation = 2").run()
  await env.DB.prepare("UPDATE settings SET time_zone = 'Europe/Berlin'").run()
  expect(await read()).toEqual({ revision: 7, generation: 2, timeZone: "Europe/Berlin" })
})

it("fails when the row is gone, because no commit would be guarded then", async () => {
  await env.DB.prepare("DELETE FROM data_state").run()
  await expect(read()).rejects.toThrow("Impossible")
})
