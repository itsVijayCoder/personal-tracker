import type { ChangeRecord } from "@/shared/commit"
import type { StoredSettings } from "../domain"

export interface ChangeReader {
  find: (id: string) => Promise<ChangeRecord | null>
}

export interface SettingsReader {
  /** The one row, which is always there. */
  row: () => Promise<StoredSettings>
}
