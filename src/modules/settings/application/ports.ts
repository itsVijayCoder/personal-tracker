import type { ChangeRecord } from "@/shared/commit"
import type { OwnRows, OwnTable, StoredSettings } from "../domain"

export interface ChangeReader {
  find: (id: string) => Promise<ChangeRecord | null>
}

/** For the scheduled job alone. */
export interface ChangeCleaner {
  /** Removes a small part of the records saved up to then. The revision stays. */
  clear: (savedBy: number) => Promise<void>
}

export interface SettingsReader {
  /** The one row, which is always there. */
  row: () => Promise<StoredSettings>
}

export interface ExportReader {
  /** The permission, the state and the rows after this id, all from one moment. */
  page: (
    table: OwnTable,
    asked: { after: string; grantId: string; now: number },
  ) => Promise<{ isAllowed: boolean; revision: number; rows: readonly OwnRows[OwnTable][] }>
}
