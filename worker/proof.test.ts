import { env } from "cloudflare:workers"
import { createScheduledController } from "cloudflare:test"
import { expect, it, vi } from "vitest"
import worker from "./proof"

const runAt = (time: string, bindings: object = {}) =>
  worker.scheduled(createScheduledController({ scheduledTime: new Date(time) }), {
    ...env,
    ...bindings,
  })

it("answers like the app itself, and says which request was the first of this copy", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined)
  for (const first of [true, false]) {
    const response = await worker.fetch(new Request("https://app.test/api/health"), env)
    expect(await response.json()).toEqual({ ok: true })
    // Before the line of the app, so that a request that is stopped has said it too.
    expect(log.mock.calls[0]).toEqual([JSON.stringify({ first })])
    log.mockClear()
  }
})

it("reads the database on schedule and writes one line without any data", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined)
  await runAt("2026-12-25T04:30:00Z")
  expect(log.mock.calls).toHaveLength(1)
  expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toEqual({
    route: "scheduled",
    status: 200,
    reference: "2026-12-25T04:30:00.000Z",
    ms: expect.any(Number) as number,
  })
})

it("fails where Cloudflare can see it when the database is down", async () => {
  const DB = { prepare: () => ({ first: () => Promise.reject(new Error("D1_ERROR")) }) }
  await expect(runAt("2026-12-25T04:30:00Z", { DB })).rejects.toThrow("D1_ERROR")
})
