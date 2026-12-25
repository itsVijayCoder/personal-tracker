import type { Definitions, SettingKey } from "./definition"
import { lookSettings } from "./look"
import { privacySettings } from "./privacy"

export type { SettingDefinition, SettingGroup, SettingKey, Settings } from "./definition"

/** Every setting there is, in the order of its page. */
export const definitions: Definitions = { ...lookSettings, ...privacySettings }

export const settingKeys = Object.keys(definitions) as SettingKey[]
