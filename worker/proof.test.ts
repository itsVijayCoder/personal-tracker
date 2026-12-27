import { env } from "cloudflare:workers"
import { createScheduledController } from "cloudflare:test"
import { expect, it, vi } from "vitest"
import worker from "./proof"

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

it("names a scheduled run first, and then does what the app does", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined)
  await worker.scheduled(
    createScheduledController({ scheduledTime: new Date("2026-12-25T04:30:00Z") }),
    env,
  )
  const lines = log.mock.calls.map(([line]) => JSON.parse(String(line)) as object)
  expect(lines).toMatchObject([
    { first: false },
    { route: "scheduled", status: 200, reference: "2026-12-25T04:30:00.000Z", ms: 0 },
    { route: "job: assume bills", status: 200 },
    { route: "job: make card bills", status: 200 },
    { route: "job: clear what is over", status: 200 },
  ])
})
