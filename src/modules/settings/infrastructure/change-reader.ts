import { eq } from "drizzle-orm"
import type { Database } from "@/platform/database/open"
import { changes } from "@/platform/database/schema/commit"
import type { ChangeReader } from "../application"

export const makeChangeReader = (database: Database): ChangeReader => ({
  find: async (id) =>
    (await database.select().from(changes).where(eq(changes.id, id)).get()) ?? null,
})
