import type { Database } from "@/platform/database/open"
import { settings } from "@/platform/database/schema/settings"
import { invariant } from "@/shared/invariant"
import type { SettingsReader } from "../application"

export function makeSettingsReader(database: Database): SettingsReader {
  const settingsRow = database.select().from(settings).prepare()
  return {
    row: async () => {
      const row = await settingsRow.get()
      invariant(row !== undefined, "a database without its first rows")
      return row
    },
  }
}
