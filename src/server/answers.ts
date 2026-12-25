import { AppError, type ErrorCode, STATUS } from "@/shared/errors"

const headers = {
  "cache-control": "no-store",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
}

export const answer = (result: unknown, cookies: readonly string[] = []): Response =>
  Response.json(result, {
    headers: [
      ...Object.entries(headers),
      ...cookies.map((cookie): [string, string] => ["set-cookie", cookie]),
    ],
  })

const refuse = (code: ErrorCode, message: string, detail?: Record<string, string>): Response =>
  Response.json({ code, message, detail }, { status: STATUS[code], headers })

/** The one shape of every error. Only an `AppError` was written to be read by a person. */
export const answerError = (error: unknown, reference: string): Response =>
  error instanceof AppError
    ? refuse(error.code, error.message, error.detail)
    : refuse("unexpected", "Something went wrong. Try again in a moment.", { reference })
