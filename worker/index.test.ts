import { createScheduledController } from "cloudflare:test"
import { env } from "cloudflare:workers"
import { expect, it, vi } from "vitest"
import { makeApp } from "@/server/app"
import { makeStores } from "@/server/container"
import {
  accountRow,
  categoryOf,
  checkRow,
  itemRow,
  startCategories,
  startTypes,
} from "../tests/fixtures/lists"
import { inD1 } from "../tests/worker/money-worlds"
import worker from "./index"

const fetchFrom = (path: string, bindings: object = {}, method = "GET") =>
  worker.fetch(new Request(`https://app.test${path}`, { method }), { ...env, ...bindings })

it("says that it is running, after asking the database", async () => {
  const response = await fetchFrom("/api/health")
  expect(response.status).toBe(200)
  expect(response.headers.get("cache-control")).toBe("no-store")
  expect(await response.json()).toEqual({ ok: true })
})

it("answers a HEAD request like a GET", async () => {
  expect((await fetchFrom("/api/health", {}, "HEAD")).status).toBe(200)
})

it("does not say so when the database is down", async () => {
  vi.spyOn(console, "log").mockImplementation(() => undefined)
  const DB = {
    prepare: () => ({ bind: () => ({}) }),
    batch: () => Promise.reject(new Error("D1_ERROR")),
  }
  const app = makeApp(makeStores({ DB } as unknown as Env))
  const response = await app.fetch(new Request("https://app.test/api/health"), env)
  expect(response.status).toBe(500)
  expect(await response.json()).toMatchObject({ code: "unexpected" })
})

it("answers an unknown address in the shape of every error", async () => {
  const response = await fetchFrom("/api/x?q=lunch")
  expect(response.status).toBe(404)
  expect(response.headers.get("cache-control")).toBe("no-store")
  expect(await response.json()).toEqual({
    code: "not_found",
    message: "This address does not exist.",
  })
})

it("hides the details of a failure outside the routes as well", async () => {
  vi.spyOn(console, "log").mockImplementation(() => undefined)
  const response = await fetchFrom("/api/health", { ENVIRONMENT: "test", FIXED_NOW: "lunch" })
  expect(response.status).toBe(500)
  expect(await response.text()).not.toContain("lunch")
})

it("looks after the bills on schedule", async () => {
  vi.spyOn(console, "log").mockImplementation(() => undefined)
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
