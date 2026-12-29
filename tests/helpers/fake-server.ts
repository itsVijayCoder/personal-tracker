import { vi } from "vitest"
import type * as z from "zod"
import type { Contract } from "../../src/shared/contract"
import { type ErrorCode, STATUS } from "../../src/shared/errors"

interface Asked {
  path: string
  input: unknown
}
type Answer = (input: never) => unknown

export const refuse = (code: ErrorCode, message: string, detail?: unknown): Response =>
  Response.json({ code, message, detail }, { status: STATUS[code] })

/** Stands in for the network of a page. A request that no test expects fails the test. */
export function fakeServer() {
  const answers = new Map<string, Answer>()
  const asked: Asked[] = []

  vi.stubGlobal("fetch", async (address: string, { body }: RequestInit) => {
    const { pathname, searchParams } = new URL(address, "https://app.test")
    const input: unknown =
      typeof body === "string" ? JSON.parse(body) : Object.fromEntries(searchParams)
    asked.push({ path: pathname, input })
    const answer = answers.get(pathname)
    if (answer === undefined) throw new Error(`nobody expected ${pathname}`)
    const result = await answer(input as never)
    return result instanceof Response ? result : Response.json(result)
  })

  return {
    /** From now on, answers this route so. A `Response` goes out as it is. */
    on: <I extends z.ZodType, O>(
      { path, input }: Contract<I, O>,
      answer: (input: z.output<I>) => O | Response | Promise<O | Response>,
    ) => {
      // As the real server does, or a value that a contract turns into another stays as it was sent.
      answers.set(path, (sent) => answer(input.parse(sent)))
    },
    asked: ({ path }: { path: string }) =>
      asked.filter((one) => one.path === path).map(({ input }) => input),
  }
}
