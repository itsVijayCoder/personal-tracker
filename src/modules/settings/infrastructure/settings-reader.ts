import type { Database } from "@/platform/database/open"
import { settings } from "@/platform/database/schema/settings"
import { invariant } from "@/shared/invariant"
import type { SettingsReader } from "../application"

export const makeSettingsReader = (database: Database): SettingsReader => ({
  row: async () => {
    const row = await database.select().from(settings).get()
    invariant(row !== undefined, "a database without its first rows")
    return row
  },
})
