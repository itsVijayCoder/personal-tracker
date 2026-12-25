import { afterEach, expect, it, vi } from "vitest"
import * as z from "zod"
import { contract } from "@/shared/contract"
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
