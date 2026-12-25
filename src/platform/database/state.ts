import { sql } from "drizzle-orm"
import type { Context } from "@/shared/use-case"
import { invariant } from "@/shared/invariant"
import type { Database } from "./open"
import { dataState } from "./schema/commit"
import { settings } from "./schema/settings"

export type State = Pick<Context, "revision" | "generation" | "timeZone">

/** One row, so that it comes from one moment. A batch can read it together with something else. */
export const stateQuery = (database: Database) =>
  database
    .select({
      revision: dataState.revision,
      generation: dataState.generation,
      timeZone: settings.timeZone,
    })
    .from(dataState)
    .innerJoin(settings, sql`true`)

export function theState([state]: State[]): State {
  invariant(state !== undefined, "a database without its first rows")
  return state
}

/** What a request is based on. Read before anything else. */
export const readState = async (database: Database): Promise<State> =>
  theState(await stateQuery(database))
