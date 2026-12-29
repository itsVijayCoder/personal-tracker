import type { StoredSettings } from "../../src/modules/settings/domain"

/** The one row as the migration writes it, with what a test wants to be different. */
export const settingsRow = (different: Partial<StoredSettings> = {}): StoredSettings => ({
  id: "settings",
  version: 0,
  updatedAt: 0,
  timeZone: "Asia/Kolkata",
  lockAfter: 1,
  payAccountId: null,
  incomeAccountId: null,
  cushion: 1_000_000,
  monthlyBudget: null,
  setUpNext: "accounts",
  trackingSince: null,
  look: {},
  layout: {},
  ...different,
})
