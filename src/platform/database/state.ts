import type { Context } from "@/shared/use-case"
import { invariant } from "@/shared/invariant"
import type { Database } from "./open"
import { dataState } from "./schema/commit"
import { settings } from "./schema/settings"

export type State = Pick<Context, "revision" | "generation" | "timeZone">

/** What a request is based on, all from one moment. Read before anything else. */
export async function readState(database: Database): Promise<State> {
  const [[state], [zone]] = await database.batch([
    database
      .select({ revision: dataState.revision, generation: dataState.generation })
      .from(dataState),
    database.select({ timeZone: settings.timeZone }).from(settings),
  ])
  invariant(state !== undefined && zone !== undefined, "a database without its first rows")
  return { ...state, ...zone }
}
