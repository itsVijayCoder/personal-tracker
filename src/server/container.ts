import { type Clock, clockFor } from "@/platform/clock"
import { openDatabase } from "@/platform/database/open"
import { readState } from "@/platform/database/state"
import type { UseCase } from "@/shared/use-case"

export interface Container {
  clock: Clock
  checkHealth: UseCase<unknown, { ok: true }>
}

/** The only place that joins use cases to the real clock and database. Made anew for each request. */
export const makeContainer = (env: Env): Container => ({
  clock: clockFor(env),
  checkHealth: async () => {
    await readState(openDatabase(env))
    return { ok: true }
  },
})
