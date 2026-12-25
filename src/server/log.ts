import { AppError } from "@/shared/errors"

export interface LogLine {
  /** The name from the contract, never the address that was asked for. */
  route: string
  status: number
  reference: string
  ms: number
}

/** Follows the causes, because Drizzle wraps what D1 threw. */
function sqliteCode(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined
  return /\bSQLITE_[A-Z_]+/.exec(error.message)?.[0] ?? sqliteCode(error.cause)
}

/**
 * Writes one line for each request. Of a failure it keeps the class and the code of SQLite, and
 * never a message or a stack: Drizzle and SQLite put values into them.
 */
export function log(line: LogLine, failure?: unknown): void {
  const unexpected = failure !== undefined && !(failure instanceof AppError)
  console.log(
    JSON.stringify({
      ...line,
      ...(unexpected && {
        error: failure instanceof Error ? failure.name : typeof failure,
        sqlite: sqliteCode(failure),
      }),
    }),
  )
}
