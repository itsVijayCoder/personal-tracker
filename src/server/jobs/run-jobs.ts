import { AppError, STATUS } from "@/shared/errors"
import { newId } from "@/shared/id"
import type { Context } from "@/shared/use-case"
import type { Container } from "../container"
import { log } from "../log"

export interface Job {
  /** Stands in the log, as the route does for a request. */
  name: string
  /** Says whether it found something to do. If not, it waits for the next day or the next change. */
  run: (use: Container, context: Context) => Promise<boolean>
}

/**
 * Runs one after the other, each on what is true when it starts, as the one before it may have
 * saved. One that fails is named in the log and stops no other. When somebody saved in between it
 * is `busy`, has changed nothing, and the next run does its work.
 */
export async function runJobs(
  jobs: readonly Job[],
  use: Container,
  readContext: () => Promise<Context>,
): Promise<void> {
  const reference = newId()
  for (const { name, run } of jobs) {
    const start = use.clock.now()
    const finish = (status: number, failure?: unknown) => {
      log({ route: `job: ${name}`, status, reference, ms: use.clock.now() - start }, failure)
    }
    try {
      const context = await readContext()
      if (await use.quietJobs.has(name, context)) continue
      if (!(await run(use, context))) await use.quietJobs.add(name, context)
      finish(200)
    } catch (error) {
      finish(error instanceof AppError ? STATUS[error.code] : STATUS.unexpected, error)
    }
  }
}
