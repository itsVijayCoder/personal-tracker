import * as z from "zod"
import type { Contract } from "@/shared/contract"
import { type ErrorCode, STATUS } from "@/shared/errors"

/** What the server refused, or `unavailable` when it could not be reached. */
export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly detail: Record<string, string> = {},
    /** Of the answer that came, also when it was not the app's. Zero when none came. */
    readonly status: number = STATUS[code],
  ) {
    super(message)
  }
}

const refusal = z.object({
  code: z.custom<ErrorCode>((code) => typeof code === "string" && code in STATUS),
  message: z.string(),
  detail: z.record(z.string(), z.string()).optional(),
})

const unreachable = (response: Response | null) => {
  const message = "The app cannot be reached. Check the connection and try again."
  return new ApiError("unavailable", message, {}, response?.status ?? 0)
}

function toRequest(method: "GET" | "POST", path: string, input: unknown): [string, RequestInit] {
  if (method === "POST") {
    const headers = { "content-type": "application/json" }
    return [path, { method, headers, body: JSON.stringify(input) }]
  }
  const given = Object.entries(input ?? {}).filter(([, value]) => value !== undefined)
  const query = new URLSearchParams(given.map(([name, value]) => [name, String(value)]))
  return [query.size > 0 ? `${path}?${query}` : path, { method }]
}

interface Options {
  /** Stops it, when the answer matters to nobody any more. */
  signal?: AbortSignal
  /** Goes out even when the page is closed or put away in the same moment. */
  keepalive?: boolean
}

async function ask<I extends z.ZodType, O>(
  { method, path }: Contract<I, O>,
  input: z.input<I>,
  options: Options,
): Promise<O> {
  const [address, request] = toRequest(method, path, input)
  const response = await fetch(address, { ...request, ...options }).catch(() => null)
  // An answer that is not JSON comes from something in between, such as a hotel's sign-in page.
  const body: unknown = await response?.json().catch(() => undefined)
  if (response === null || body === undefined) throw unreachable(response)
  // The server built this from the same contract, so its type is known without another check.
  if (response.ok) return body as O

  const refused = refusal.safeParse(body)
  if (!refused.success) throw unreachable(response)
  throw new ApiError(refused.data.code, refused.data.message, refused.data.detail)
}

const triesInAll = 3

/** Of another length each time, so that two devices do not meet again. */
const aShortWhile = () => new Promise((resolve) => setTimeout(resolve, 50 + Math.random() * 200))

/**
 * Calls a route. The contract gives the types of the input and of the result.
 *
 * `busy` promises that nothing was stored, so the same request goes out again. No other answer
 * promises that, and none is repeated here. Nor is it once `signal` says stop.
 */
export async function call<I extends z.ZodType, O>(
  contract: Contract<I, O>,
  input: z.input<I>,
  options: Options = {},
): Promise<O> {
  for (let tries = 1; ; tries++) {
    try {
      return await ask(contract, input, options)
    } catch (error) {
      const busy = error instanceof ApiError && error.code === "busy"
      if (!busy || tries === triesInAll) throw error
      await aShortWhile()
      if (options.signal?.aborted === true) throw error
    }
  }
}

/** Whether the same request could still succeed: the server was busy, broken or out of reach. */
export const mayWorkLater = (error: unknown): boolean =>
  error instanceof ApiError && (error.code === "busy" || STATUS[error.code] >= 500)

/** Whether somebody understood the request and said no, so that asking the same again is no use. */
export const wasRefused = (error: unknown): boolean =>
  error instanceof ApiError && error.status >= 400 && error.status < 500

/** Whether a change could be stored although it failed: the answer to it was lost, or made no sense. */
export const mayBeStored = (error: unknown): boolean =>
  !wasRefused(error) && !(error instanceof ApiError && error.code === "busy")
