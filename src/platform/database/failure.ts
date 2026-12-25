/** Looks for a pattern in the message of an error and of its causes: Drizzle wraps what D1 threw. */
export function findInFailure(error: unknown, pattern: RegExp): string | undefined {
  if (!(error instanceof Error)) return undefined
  return pattern.exec(error.message)?.[0] ?? findInFailure(error.cause, pattern)
}
