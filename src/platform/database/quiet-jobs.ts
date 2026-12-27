import { and, eq } from "drizzle-orm"
import type { Context } from "@/shared/use-case"
import type { Database } from "./open"
import { quietJobs } from "./schema/commit"

type Seen = Pick<Context, "revision" | "today">

/**
 * Remembers which scheduled jobs found nothing to do. Most runs meet a new copy of the Worker, where
 * reading all the money takes more processor time than a run should.
 */
export const makeQuietJobs = (database: Database) => ({
  /** Whether nothing was saved since, on the same day. */
  has: async (name: string, { revision, today }: Seen): Promise<boolean> => {
    const found = await database
      .select({ name: quietJobs.name })
      .from(quietJobs)
      .where(
        and(eq(quietJobs.name, name), eq(quietJobs.revision, revision), eq(quietJobs.day, today)),
      )
    return found.length > 0
  },
  /** With the revision that the job has seen, so whatever was saved meanwhile is looked at. */
  add: async (name: string, { revision, today: day }: Seen): Promise<void> => {
    await database
      .insert(quietJobs)
      .values({ name, revision, day })
      .onConflictDoUpdate({ target: quietJobs.name, set: { revision, day } })
  },
})
