import { findInFailure } from "@/platform/database/failure"
import { AppError } from "@/shared/errors"

export interface LogLine {
  /** The name from the contract, never the address that was asked for. */
  route: string
  status: number
  reference: string
  ms: number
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
        sqlite: findInFailure(failure, /\bSQLITE_[A-Z_]+/),
      }),
    }),
  )
}
