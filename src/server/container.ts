import { type Clock, clockFor } from "@/platform/clock"
import { pingDatabase } from "@/platform/database"
import type { UseCase } from "@/shared/use-case"

export interface Container {
  clock: Clock
  checkHealth: UseCase<unknown, { ok: true }>
}

/** The only place that joins use cases to the real clock and database. Made anew for each request. */
export const makeContainer = (env: Env): Container => ({
  clock: clockFor(env),
  checkHealth: async () => {
    await pingDatabase(env.DB)
    return { ok: true }
  },
})
