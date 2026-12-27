import { createScheduledController } from "cloudflare:test"
import { env } from "cloudflare:workers"
import { expect, it, vi } from "vitest"
import {
  accountRow,
  categoryOf,
  checkRow,
  itemRow,
  startCategories,
  startTypes,
} from "../tests/fixtures/lists"
import { inD1 } from "../tests/worker/money-worlds"
import worker from "."

it("answers the app, and looks after the bills on schedule", async () => {
  vi.spyOn(console, "log").mockImplementation(() => undefined)
  const response = await worker.fetch(new Request("https://app.test/api/health"), env)
  expect(await response.json()).toEqual({ ok: true })

  const app = await inD1({
    accountTypes: startTypes,
    accounts: [accountRow("Main bank")],
    balanceChecks: [checkRow("Main bank", 20_000_00)],
    categories: startCategories,
    items: [itemRow("Rent", { categoryId: categoryOf("House").id, startsOn: "2026-12-05" })],
  })
  const at = { ENVIRONMENT: "test", FIXED_NOW: "2026-12-26T04:00:00Z" }
  await worker.scheduled(createScheduledController(), { ...env, ...at })
  expect(await app.rows("transactions")).toMatchObject([{ date: "2026-12-05", assumed: true }])
})
