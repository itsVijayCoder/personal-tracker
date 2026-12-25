import { and, eq, notExists, sql } from "drizzle-orm"
import type { Database } from "@/platform/database/open"
import { devices, grants } from "@/platform/database/schema/access"
import { usedOnce } from "@/platform/database/schema/commit"
import { settings } from "@/platform/database/schema/settings"
import { stateQuery, theState } from "@/platform/database/state"
import { invariant } from "@/shared/invariant"
import type { Session } from "../domain"

/** Finds the session of a request by the hashes of its tokens, in one batch with the revision. */
export const makeSessionReader =
  (database: Database) => async (hashes: { session: string | null; grant: string | null }) => {
    const used = database
      .select({ key: usedOnce.key })
      .from(usedOnce)
      .where(and(eq(usedOnce.kind, "grant"), eq(usedOnce.key, grants.id)))
    // Nothing equals NULL, so without a token there is no row.
    const [states, [chosen], [device], [grant]] = await database.batch([
      stateQuery(database),
      database.select({ lockAfter: settings.lockAfter }).from(settings),
      database
        .select()
        .from(devices)
        .where(sql`${devices.tokenHash} = ${hashes.session}`),
      database
        .select()
        .from(grants)
        .where(and(sql`${grants.tokenHash} = ${hashes.grant}`, notExists(used))),
    ])
    invariant(chosen !== undefined, "a database without its first rows")
    const session: Session = { device: device ?? null, grant: grant ?? null, ...chosen }
    return { state: theState(states), session }
  }
