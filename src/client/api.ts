import * as z from "zod"
import type { Contract } from "@/shared/contract"
import { type ErrorCode, STATUS } from "@/shared/errors"

/** What the server refused, or `unavailable` when it could not be reached. */
export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly detail: Record<string, string> = {},
  ) {
    super(message)
  }
}

const refusal = z.object({
  code: z.custom<ErrorCode>((code) => typeof code === "string" && code in STATUS),
  message: z.string(),
  detail: z.record(z.string(), z.string()).optional(),
})

const unreachable = () =>
  new ApiError("unavailable", "The app cannot be reached. Check the connection and try again.")

function toRequest(method: "GET" | "POST", path: string, input: unknown): [string, RequestInit] {
  if (method === "POST") {
    const headers = { "content-type": "application/json" }
    return [path, { method, headers, body: JSON.stringify(input) }]
  }
  const given = Object.entries(input ?? {}).filter(([, value]) => value !== undefined)
  const query = new URLSearchParams(given.map(([name, value]) => [name, String(value)]))
  return [query.size > 0 ? `${path}?${query}` : path, { method }]
}

/** Calls a route. The contract gives the types of the input and of the result. */
export async function call<I extends z.ZodType, O>(
  { method, path }: Contract<I, O>,
  input: z.input<I>,
): Promise<O> {
  const response = await fetch(...toRequest(method, path, input)).catch(() => null)
  // An answer that is not JSON comes from something in between, such as a hotel's sign-in page.
  const body: unknown = await response?.json().catch(() => undefined)
  if (response === null || body === undefined) throw unreachable()
  // The server built this from the same contract, so its type is known without another check.
  if (response.ok) return body as O

  const refused = refusal.safeParse(body)
  if (!refused.success) throw unreachable()
  throw new ApiError(refused.data.code, refused.data.message, refused.data.detail)
}
