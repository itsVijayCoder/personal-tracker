import { and, eq, inArray, lte, notExists } from "drizzle-orm"
import type { Database } from "@/platform/database/open"
import { devices, grants } from "@/platform/database/schema/access"
import { usedOnce } from "@/platform/database/schema/commit"
import type { ExpiredStore } from "../application"

/** Of each table. The next run takes the others. */
const atOnce = 100

export function makeExpiredStore(database: Database): ExpiredStore {
  /** Marks of recovery codes and of the owner are never over. */
  const usedMarks = (kind: "challenge" | "grant", isOver: Parameters<typeof and>[0]) => {
    const over = database
      .select({ key: usedOnce.key })
      .from(usedOnce)
      .where(and(eq(usedOnce.kind, kind), isOver))
      .limit(atOnce)
    return database
      .delete(usedOnce)
      .where(and(eq(usedOnce.kind, kind), inArray(usedOnce.key, over)))
  }
  const grantOfMark = database
    .select({ id: grants.id })
    .from(grants)
    .where(eq(grants.id, usedOnce.key))

  return {
    async clear({ endedBy, usedBy }) {
      const ended = (table: typeof devices | typeof grants) =>
        database
          .delete(table)
          .where(
            inArray(
              table.id,
              database
                .select({ id: table.id })
                .from(table)
                .where(lte(table.expiresAt, endedBy))
                .limit(atOnce),
            ),
          )
      await database.batch([
        ended(grants),
        // Its grants go with it.
        ended(devices),
        usedMarks("challenge", lte(usedOnce.usedAt, usedBy)),
        // After the grants: without its mark, one that was used could be used again.
        usedMarks("grant", notExists(grantOfMark)),
      ])
    },
  }
}
