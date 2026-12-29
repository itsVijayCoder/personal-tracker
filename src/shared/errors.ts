export const STATUS = {
  invalid: 422,
  signed_out: 401,
  locked: 423,
  needs_fresh: 403,
  wrong_origin: 403,
  not_found: 404,
  conflict: 409,
  busy: 409,
  rule: 422,
  /** Goals would hold what is not there, and a person has to say which one it came from. */
  goals: 409,
  too_large: 413,
  too_many: 429,
  unavailable: 503,
  unexpected: 500,
} as const

export type ErrorCode = keyof typeof STATUS

/** Something that can happen in ordinary use. The message is for the person reading the screen. */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly detail?: Record<string, string>,
  ) {
    super(message)
  }
}
