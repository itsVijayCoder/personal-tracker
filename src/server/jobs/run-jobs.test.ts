import { env } from "cloudflare:workers"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { contextOf } from "../../../tests/helpers/context"
import { busy } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import type { Context } from "@/shared/use-case"
import { makeContainer } from "../container"
import { type Job, runJobs } from "."

const use = makeContainer(env)
const lines: unknown[] = []

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM quiet_jobs").run()
  vi.spyOn(console, "log").mockImplementation((line: string) => {
    lines.push(JSON.parse(line))
  })
})
afterEach(() => {
  lines.length = 0
  vi.restoreAllMocks()
})

/** The revision goes up with each reading, so that a test sees which one a job was given. */
function countedContexts() {
  let revision = 0
  return () => Promise.resolve(contextOf({ revision: (revision += 1) }))
}
const failing = (name: string, error: Error): Job => ({ name, run: () => Promise.reject(error) })

describe("the jobs of a run", () => {
  it("happen one after the other, each with a context that was read for it", async () => {
    const seen: string[] = []
    const job = (name: string): Job => ({
      name,
      run: async (given, { revision }: Context) => {
        expect(given).toBe(use)
        seen.push(`${name} starts with ${String(revision)}`)
        await Promise.resolve()
        seen.push(`${name} ends`)
        return true
      },
    })
    await runJobs([job("first"), job("second")], use, countedContexts())
    expect(seen).toEqual([
      ...["first starts with 1", "first ends", "second starts with 2", "second ends"],
    ])
  })

  it("leave one line each, with the name, the status and one reference for the run", async () => {
    const done: Job = { name: "look around", run: () => Promise.resolve(true) }
    await runJobs([done, done], use, countedContexts())
    expect(lines).toHaveLength(2)
    expect(lines[0]).toEqual({
      route: "job: look around",
      status: 200,
      reference: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
      ms: expect.any(Number) as unknown,
    })
    expect(new Set(lines.map((line) => (line as { reference: string }).reference)).size).toBe(1)
  })

  it("do not stop each other, and one that fails is named without what was in it", async () => {
    let ran = 0
    const last: Job = { name: "last", run: () => Promise.resolve((ran += 1) > 0) }
    const broken = new Error("Failed query: insert Dinner 57000", {
      cause: new Error("D1_ERROR: SQLITE_CONSTRAINT_CHECK"),
    })
    await runJobs([failing("broken", broken), last], use, countedContexts())
    expect(ran).toBe(1)
    expect(lines).toMatchObject([
      { route: "job: broken", status: 500, error: "Error", sqlite: "SQLITE_CONSTRAINT_CHECK" },
      { route: "job: last", status: 200 },
    ])
    expect(JSON.stringify(lines)).not.toMatch(/Dinner|57000/)
  })

  it("say that somebody saved in between as busy, which is no failure", async () => {
    await runJobs(
      [failing("beaten", busy()), failing("refused", new AppError("rule", "Not so."))],
      use,
      countedContexts(),
    )
    expect(lines).toMatchObject([
      { route: "job: beaten", status: 409 },
      { route: "job: refused", status: 422 },
    ])
    expect(lines.some((line) => "error" in (line as object))).toBe(false)
  })

  it("are each named when the database is down, and the run ends", async () => {
    let ran = 0
    const job: Job = { name: "never", run: () => Promise.resolve((ran += 1) > 0) }
    await runJobs([job, job], use, () => Promise.reject(new Error("D1_ERROR")))
    expect(ran).toBe(0)
    expect(lines).toMatchObject([
      { route: "job: never", status: 500, error: "Error" },
      { route: "job: never", status: 500, error: "Error" },
    ])
  })
})

describe("a job that found nothing to do", () => {
  const look = async (different: Partial<Context>, found = false) => {
    let ran = 0
    const job: Job = { name: "look", run: () => Promise.resolve((ran += 1) > 0 && found) }
    await runJobs([job], use, () => Promise.resolve(contextOf(different)))
    return ran
  }

  it("waits until something was saved, or it is another day", async () => {
    expect(await look({ revision: 5 })).toBe(1)
    lines.length = 0
    expect(await look({ revision: 5, now: 1 })).toBe(0)
    // One that waits says nothing either.
    expect(lines).toEqual([])
    expect(await look({ revision: 6 })).toBe(1)
    expect(await look({ revision: 6 })).toBe(0)
    expect(await look({ revision: 6, today: "2026-12-26" })).toBe(1)
    expect(await look({ revision: 6, today: "2026-12-26" })).toBe(0)
  })

  it("does not wait after it found something, or failed", async () => {
    expect(await look({ revision: 5 }, true)).toBe(1)
    expect(await look({ revision: 5 }, true)).toBe(1)
    await runJobs([failing("look", busy())], use, () => Promise.resolve(contextOf({ revision: 5 })))
    expect(await look({ revision: 5 })).toBe(1)
  })

  it("does not keep another one waiting", async () => {
    await look({ revision: 5 })
    let ran = 0
    const other: Job = { name: "other", run: () => Promise.resolve((ran += 1) > 0) }
    await runJobs([other], use, () => Promise.resolve(contextOf({ revision: 5 })))
    expect(ran).toBe(1)
  })
})
