import type { LockAfter, MoneyStep } from "@/modules/access/domain"
import type { Stored } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import {
  definitions,
  type SettingDefinition,
  type SettingKey,
  settingKeys,
  type Settings,
} from "./definitions"

type Chosen = Record<string, unknown>

/** The one row of settings. Two of its columns are lists of choices by key. */
export interface StoredSettings extends Stored {
  timeZone: string
  lockAfter: LockAfter
  /** What an expense is paid with unless told otherwise. Null until there is an account for it. */
  payAccountId: string | null
  /** Where income arrives unless told otherwise. */
  incomeAccountId: string | null
  /** What safe to spend always leaves. */
  cushion: Paise
  /** For everything that is spent in a month. Null for none. */
  monthlyBudget: Paise | null
  /** The step of set-up that comes next, while `trackingSince` is null. */
  setUpNext: MoneyStep
  /** The day on which set-up was finished. Averages count from here. */
  trackingSince: DateKey | null
  look: Chosen
  layout: Chosen
}

/** One setting and what was chosen for it. */
export type Choice<K extends SettingKey = SettingKey> = {
  [P in K]: { key: P; value: Settings[P] }
}[K]

/** What is chosen. Something missing, unknown or broken costs that one choice, never the page. */
export function readSettings({ look, layout, ...columns }: StoredSettings): Settings {
  const stored: Chosen = { ...layout, ...look, ...columns }
  const settings: Partial<Settings> = {}
  const read = <K extends SettingKey>({ key, schema, initial }: SettingDefinition<K>) => {
    const { success, data } = schema.safeParse(stored[key])
    settings[key] = success ? data : initial
  }
  for (const key of settingKeys) read(definitions[key])
  return settings as Settings
}

/**
 * The row with one more choice. A setting that a rule uses has a column of its own name. One that
 * only changes how things are drawn needs no migration: it goes into one of the lists.
 */
export function store<Row extends StoredSettings>(
  row: Row,
  { key, group }: Pick<SettingDefinition<SettingKey>, "group"> & { key: string },
  value: unknown,
): Row {
  if (key in row) return { ...row, [key]: value }
  const list = group === "look" ? "look" : "layout"
  return { ...row, [list]: { ...row[list], [key]: value } }
}
