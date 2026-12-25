import { env } from "cloudflare:workers"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import * as z from "zod"
import { type Access, contract } from "@/shared/contract"
import { AppError } from "@/shared/errors"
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
  new Request("https://app.test/api/test/save?q=lunch", { method: "POST", body })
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
    const response = await saved.handle(valid(), env)
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(await response.json()).toEqual({ saved: 57000 })
  })

  it("leaves one log line with the route, the status, an id and a time", async () => {
    await saved.handle(valid(), env)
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
    const response = await saved.handle(send(JSON.stringify({ amount: 1.5 })), env)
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
    const response = await saved.handle(send(body()), env)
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
    const response = await route.handle(new Request("https://app.test/api/test/find?q=tea"), env)
    expect(await response.json()).toBe("tea")
  })
})

describe("a refusal", () => {
  it("keeps its code, words and detail", async () => {
    const refusal = new AppError("rule", "This account is closed.", { account: "Main bank" })
    const response = await failing(refusal).handle(valid(), env)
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
    const response = await failing(new Error("secret detail")).handle(valid(), env)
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
    await failing(new TypeError("Main bank", { cause })).handle(valid(), env)
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      status: 500,
      error: "TypeError",
      sqlite: "SQLITE_CONSTRAINT_UNIQUE",
    })
    expect(lines[0]).not.toContain("accounts.name")
  })

  it("copes with something thrown that is not an error", async () => {
    const response = await failing("secret detail").handle(valid(), env)
    expect(response.status).toBe(500)
    expect(lines.join()).not.toContain("secret detail")
  })
})

describe("access", () => {
  it.each<Access>(["device", "unlocked", "fresh"])("refuses a route that is %s", async (access) => {
    const useCase = vi.fn(() => Promise.resolve({ saved: 0 }))
    const route = defineRoute({ ...save, access }, () => useCase)
    const response = await route.handle(valid(), env)
    expect(response.status).toBe(401)
    expect(await response.json()).toMatchObject({ code: "signed_out" })
    expect(useCase).not.toHaveBeenCalled()
  })
})
