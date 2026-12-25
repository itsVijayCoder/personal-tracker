import type { Database } from "@/platform/database/open"
import { owner } from "@/platform/database/schema/access"
import type { AccessReader } from "../application"

export const makeAccessReader = (database: Database): AccessReader => ({
  hasOwner: async () => (await database.select({ id: owner.id }).from(owner)).length > 0,
})
