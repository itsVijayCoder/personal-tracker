import { inArray, lte } from "drizzle-orm"
import type { Database } from "@/platform/database/open"
import { changes } from "@/platform/database/schema/commit"
import type { ChangeCleaner } from "../application"

/** The next run takes the others. */
const atOnce = 100

export const makeChangeCleaner = (database: Database): ChangeCleaner => ({
  async clear(savedBy) {
    const old = database
      .select({ id: changes.id })
      .from(changes)
      .where(lte(changes.updatedAt, savedBy))
      .limit(atOnce)
    await database.delete(changes).where(inArray(changes.id, old))
  },
})
