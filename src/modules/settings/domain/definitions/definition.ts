import type * as z from "zod"
import type { LockAfter } from "@/modules/access/domain"
import type { Look } from "@/shared/look"

/** Everything that can be chosen in Settings, by its key. */
export interface Settings extends Look {
  /** Minutes away. A rule uses it, so it has a column of its own. */
  lockAfter: LockAfter
  /** The lock asks for it without a press. Otherwise it starts with the MPIN. */
  fingerprintFirst: boolean
  /** Hides the page as soon as the app is left. */
  cover: boolean
}
export type SettingKey = keyof Settings

/** One group is one page of Settings. */
export type SettingGroup =
  "look" | "home" | "money" | "adding" | "reminders" | "health" | "privacy" | "data"

/** All there is to say about one setting. Its row on the page, its check and its start come from here. */
export interface SettingDefinition<K extends SettingKey> {
  key: K
  group: SettingGroup
  title: string
  note?: string
  schema: z.ZodType<Settings[K]>
  /** Holds until something else is chosen, and when what is stored cannot be read. */
  initial: Settings[K]
  control:
    | { kind: "switch" }
    | {
        /** Words in a row, or colours of the app that are chosen by looking at them. */
        kind: "choice" | "swatches"
        options: readonly { value: Settings[K]; label: string }[]
      }
}
export type Definitions = { [K in SettingKey]: SettingDefinition<K> }
