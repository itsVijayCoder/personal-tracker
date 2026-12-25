import { env } from "cloudflare:workers"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import * as z from "zod"
import { type Access, contract } from "@/shared/contract"
import { AppError } from "@/shared/errors"
import { contextOf } from "../../tests/helpers/context"
import { origin, refused, signedIn } from "../../tests/worker/requests"
import { makeContainer } from "./container"
import { defineRoute } from "./define-route"

const input = z.object({ amount: z.int(), note: z.string().optional() })
const save = contract<{ saved: number }>()({
  method: "POST",
  path: "/api/test/save",
  access: "open",
  input,
})

const saved = defineRoute(
  save,
  () =>
    async ({ amount }) =>
      Promise.resolve({ saved: amount }),
)
const failing = (error: unknown) =>
  // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- code can throw anything
  defineRoute(save, () => () => Promise.reject(error))

const send = (body: BodyInit) =>
  new Request(`${origin}/api/test/save?q=lunch`, { method: "POST", headers: { origin }, body })
const valid = () => send(JSON.stringify({ amount: 57000, note: "private words" }))

const lines: string[] = []

beforeEach(() => {
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...parts: unknown[]) => {
      lines.push(parts.map(String).join(" "))
    })
  }
})

afterEach(() => {
  lines.length = 0
  vi.restoreAllMocks()
})

describe("an answer", () => {
  it("carries the result and is never stored by a cache", async () => {
    const response = await saved.handle(valid(), signedIn())
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await response.json()).toEqual({ saved: 57000 })
  })

  it("leaves one log line with the route, the status, an id and a time", async () => {
    await saved.handle(valid(), signedIn())
    expect(lines).toHaveLength(1)
    expect(JSON.parse(lines[0] ?? "")).toEqual({
      route: "POST /api/test/save",
      status: 200,
      reference: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
      ms: expect.any(Number) as unknown,
    })
  })
})

describe("input", () => {
  it("names the field that breaks the schema", async () => {
    const response = await saved.handle(send(JSON.stringify({ amount: 1.5 })), signedIn())
    expect(response.status).toBe(422)
    expect(await response.json()).toMatchObject({
      code: "invalid",
      detail: { amount: expect.any(String) as unknown },
    })
  })

  it.each([
    ["text that is not JSON", () => '{"amount":'],
    ["no body", () => ""],
    [
      "a connection that breaks halfway",
      () =>
        new ReadableStream({
          pull(controller) {
            controller.error(new Error("secret detail"))
          },
        }),
    ],
  ])("answers %s with 422, not 500", async (_, body) => {
    const response = await saved.handle(send(body()), signedIn())
    expect(response.status).toBe(422)
    expect(await response.text()).not.toContain("secret detail")
  })

  it("of a GET comes from the address", async () => {
    const find = contract<string>()({
      method: "GET",
      path: "/api/test/find",
      access: "open",
      input: z.object({ q: z.string() }),
    })
    const route = defineRoute(
      find,
      () =>
        ({ q }) =>
          Promise.resolve(q),
    )
    const response = await route.handle(new Request(`${origin}/api/test/find?q=tea`), signedIn())
    expect(await response.json()).toBe("tea")
  })
})

describe("a refusal", () => {
  it("keeps its code, words and detail", async () => {
    const refusal = new AppError("rule", "This account is closed.", { account: "Main bank" })
    const response = await failing(refusal).handle(valid(), signedIn())
    expect(response.status).toBe(422)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await response.json()).toEqual({
      code: "rule",
      message: "This account is closed.",
      detail: { account: "Main bank" },
    })
  })
})

describe("a failure nobody expected", () => {
  it("gives a reference and keeps every detail to itself", async () => {
    const response = await failing(new Error("secret detail")).handle(valid(), signedIn())
    const answer = z
      .object({ code: z.string(), detail: z.object({ reference: z.uuid() }) })
      .parse(await response.clone().json())
    expect(response.status).toBe(500)
    expect(answer.code).toBe("unexpected")
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain(answer.detail.reference)

    for (const text of [await response.text(), ...lines]) {
      for (const secret of ["secret detail", "57000", "private words", "lunch"]) {
        expect(text).not.toContain(secret)
      }
    }
  })

  it("logs the class of the error and the code of SQLite, also from a cause", async () => {
    const cause = new Error("UNIQUE constraint failed: accounts.name: SQLITE_CONSTRAINT_UNIQUE")
    await failing(new TypeError("Main bank", { cause })).handle(valid(), signedIn())
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      status: 500,
      error: "TypeError",
      sqlite: "SQLITE_CONSTRAINT_UNIQUE",
    })
    expect(lines[0]).not.toContain("accounts.name")
  })

  it("copes with something thrown that is not an error", async () => {
    const response = await failing("secret detail").handle(valid(), signedIn())
    expect(response.status).toBe(500)
    expect(lines.join()).not.toContain("secret detail")
  })
})

describe("a body", () => {
  const text = (length: number) => JSON.stringify({ amount: 1, note: "x".repeat(length) })
  const inParts = (part: string, count: number) => {
    let sent = 0
    const cancelled = vi.fn()
    const body = new ReadableStream({
      pull(controller) {
        sent += 1
        if (sent > count) controller.close()
        else controller.enqueue(new TextEncoder().encode(part))
      },
      cancel: cancelled,
    })
    return { body, cancelled, sent: () => sent }
  }

  it("may have 100 KB, counted in bytes", async () => {
    const limit = 100_000 - text(0).length
    expect((await saved.handle(send(text(limit)), signedIn())).status).toBe(200)
    const response = await saved.handle(send(text(limit + 1)), signedIn())
    expect(response.status).toBe(413)
    expect(await response.json()).toMatchObject({ code: "too_large" })
    // A rupee sign is one character and three bytes.
    const signs = JSON.stringify({ amount: 1, note: "₹".repeat(40_000) })
    expect((await saved.handle(send(signs), signedIn())).status).toBe(413)
  })

  it("is not read to its end when it does not say how large it is", async () => {
    const { body, cancelled, sent } = inParts("x".repeat(10_000), 1000)
    expect((await saved.handle(send(body), signedIn())).status).toBe(413)
    expect(cancelled).toHaveBeenCalled()
    expect(sent()).toBeLessThan(20)
  })

  it("arrives whole when it comes in parts that cut a character in two", async () => {
    const whole = new TextEncoder().encode(JSON.stringify({ amount: 7, note: "₹" }))
    const body = new ReadableStream({
      start(controller) {
        for (const byte of whole) controller.enqueue(new Uint8Array([byte]))
        controller.close()
      },
    })
    const note = defineRoute(
      save,
      () => (given) => Promise.resolve({ saved: given.note === "₹" ? 1 : 0 }),
    )
    expect(await (await note.handle(send(body), signedIn())).json()).toEqual({ saved: 1 })
  })

  it("may be larger where the contract says so", async () => {
    const route = defineRoute(
      { ...save, maxBytes: 200_000 },
      () => () => Promise.resolve({ saved: 1 }),
    )
    expect((await route.handle(send(text(150_000)), signedIn())).status).toBe(200)
    expect((await route.handle(send(text(200_000)), signedIn())).status).toBe(413)
  })
})

describe("access", () => {
  const useCase = vi.fn(() => Promise.resolve({ saved: 0 }))
  const never = (access: Access) => defineRoute({ ...save, access }, () => useCase)
  afterEach(() => useCase.mockClear())

  it.each<Access>(["device", "unlocked", "fresh"])(
    "refuses a route that is %s to somebody without a session",
    async (access) => {
      const response = await never(access).handle(valid(), makeContainer(env))
      expect(response.status).toBe(401)
      expect(await response.json()).toMatchObject({ code: "signed_out" })
      expect(useCase).not.toHaveBeenCalled()
    },
  )

  it("gives an open route the time, the day there, and the state of the data", async () => {
    await env.DB.prepare("UPDATE settings SET time_zone = 'Pacific/Kiritimati'").run()
    await env.DB.prepare("UPDATE data_state SET revision = 5").run()
    const container = { ...makeContainer(env), clock: { now: () => Date.UTC(2026, 11, 25, 12) } }
    await never("open").handle(valid(), container)
    expect(useCase).toHaveBeenCalledWith(expect.anything(), {
      now: Date.UTC(2026, 11, 25, 12),
      today: "2026-12-26",
      timeZone: "Pacific/Kiritimati",
      deviceId: null,
      grant: null,
      revision: 5,
      generation: 0,
    })
  })

  it("is asked with what the contract needs, and its answer is what the use case gets", async () => {
    const context = contextOf({ revision: 3 })
    const checkAccess = vi.fn(() => Promise.resolve(context))
    const request = valid()
    await never("fresh").handle(request, { ...signedIn(), checkAccess })
    expect(checkAccess).toHaveBeenCalledWith(request, "fresh", expect.any(Number))
    expect(useCase).toHaveBeenCalledWith({ amount: 57000, note: "private words" }, context)
    expect(useCase).toHaveBeenCalledOnce()
  })
})

describe("the order of the checks", () => {
  const stranger = (body: string) =>
    new Request(`${origin}/api/test/save`, { method: "POST", headers: { origin: "null" }, body })

  it("asks where a write comes from before anything is read", async () => {
    const checkAccess = vi.fn(() => Promise.resolve(contextOf()))
    const response = await saved.handle(stranger("{}"), { ...signedIn(), checkAccess })
    expect(response.status).toBe(403)
    expect(checkAccess).not.toHaveBeenCalled()
  })

  it("does not look at the body of somebody who may not come in", async () => {
    const request = send("not json")
    expect((await saved.handle(request, refused("locked"))).status).toBe(423)
    expect(request.bodyUsed).toBe(false)
  })
})

it("runs a use case once, also when it answers busy", async () => {
  const useCase = vi.fn(() => Promise.reject(new AppError("busy", "Could not save just now.")))
  const response = await defineRoute(save, () => useCase).handle(valid(), signedIn())
  expect(response.status).toBe(409)
  expect(useCase).toHaveBeenCalledOnce()
})
