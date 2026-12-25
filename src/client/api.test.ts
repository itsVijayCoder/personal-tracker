import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import * as z from "zod"
import { contract } from "@/shared/contract"
import { STATUS } from "@/shared/errors"
import { ApiError, call } from "./api"

const find = contract<{ found: number }>()({
  method: "GET",
  path: "/api/test/find",
  access: "open",
  input: z.object({ q: z.string(), page: z.coerce.number().optional() }),
})
const save = contract<{ saved: boolean }>()({
  method: "POST",
  path: "/api/test/save",
  access: "open",
  input: z.object({ amount: z.int() }),
})

const answer = (respond: () => Response | Promise<Response>) => {
  const fetched = vi.fn<typeof fetch>(async () => respond())
  vi.stubGlobal("fetch", fetched)
  return fetched
}

afterEach(() => vi.unstubAllGlobals())

it("puts the input of a read into the address", async () => {
  const fetched = answer(() => Response.json({ found: 2 }))
  expect(await call(find, { q: "tea & milk", page: undefined })).toEqual({ found: 2 })
  expect(fetched).toHaveBeenCalledWith("/api/test/find?q=tea+%26+milk", { method: "GET" })
})

it("puts the input of a write into the body", async () => {
  const fetched = answer(() => Response.json({ saved: true }))
  await call(save, { amount: 57000 })
  expect(fetched).toHaveBeenCalledWith("/api/test/save", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: '{"amount":57000}',
  })
})

it("throws what the server refused, with its code and detail", async () => {
  answer(() =>
    Response.json(
      { code: "invalid", message: "Check this.", detail: { amount: "Too small" } },
      { status: 422 },
    ),
  )
  const failure = await call(save, { amount: 0 }).catch((error: unknown) => error)
  expect(failure).toBeInstanceOf(ApiError)
  expect(failure).toMatchObject({
    code: "invalid",
    message: "Check this.",
    detail: { amount: "Too small" },
  })
})

it.each([
  ["no connection", () => Promise.reject(new TypeError("Failed to fetch"))],
  ["a page of the hosting", () => new Response("<h1>1027</h1>", { status: 429 })],
  ["the page of a hotel network", () => new Response("<h1>Sign in</h1>", { status: 200 })],
])("says that the app cannot be reached: %s", async (_, respond) => {
  answer(respond)
  await expect(call(save, { amount: 1 })).rejects.toMatchObject({ code: "unavailable" })
})

describe("busy", () => {
  const busy = () =>
    Response.json({ code: "busy", message: "Could not save just now." }, { status: 409 })

  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  /** Answers with each in turn, and with the last one from then on. */
  const inTurn = (...answers: (() => Response)[]) => {
    let next = 0
    return answer(() => (answers[Math.min(next++, answers.length - 1)] ?? busy)())
  }

  it("is sent again, the same request, after a short wait of another length each time", async () => {
    const fetched = inTurn(busy, busy, () => Response.json({ saved: true }))
    const wait = vi.spyOn(globalThis, "setTimeout")
    const saved = call(save, { amount: 1 })
    await vi.runAllTimersAsync()
    expect(await saved).toEqual({ saved: true })
    expect(fetched).toHaveBeenCalledTimes(3)
    expect(new Set(fetched.mock.calls.map((sent) => JSON.stringify(sent))).size).toBe(1)

    const waited = wait.mock.calls.map(([, ms]) => Number(ms))
    expect(waited).toHaveLength(2)
    expect(waited[0]).not.toBe(waited[1])
    for (const ms of waited) expect(ms).toBeLessThan(500)
  })

  it("is given up after three times in all", async () => {
    const fetched = inTurn(busy)
    const refused = expect(call(save, { amount: 1 })).rejects.toMatchObject({ code: "busy" })
    await vi.runAllTimersAsync()
    await refused
    expect(fetched).toHaveBeenCalledTimes(3)
  })

  it.each(Object.entries(STATUS).filter(([code]) => code !== "busy"))(
    "is the only reason to send again, not %s",
    async (code, status) => {
      const fetched = inTurn(() => Response.json({ code, message: "No." }, { status }))
      const refused = expect(call(save, { amount: 1 })).rejects.toMatchObject({ code })
      await vi.runAllTimersAsync()
      await refused
      expect(fetched).toHaveBeenCalledOnce()
    },
  )
})
