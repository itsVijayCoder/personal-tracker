import type { Committer } from "@/shared/commit"
import type { UseCase } from "@/shared/use-case"
import {
  type Choice,
  definitions,
  readSettings,
  store,
  type StoredSettings,
  type Settings,
} from "../domain"
import type { SettingsReader } from "./ports"

/** Stores one choice. There is no version to send: of two devices, the one that chose last wins. */
export const makeSaveSetting =
  (ports: {
    settings: SettingsReader
    commit: Committer<{ settings: StoredSettings }>
  }): UseCase<Choice, { settings: Settings; changeId: string | null }> =>
  async ({ key, value }, context) => {
    const before = await ports.settings.row()
    const now = readSettings(before)
    if (now[key] === value) return { settings: now, changeId: null }

    const definition = definitions[key]
    const after = store(before, definition, value)
    const { changeId } = await ports.commit.commit(
      [{ op: "update", table: "settings", before, after }],
      { label: definition.title, undo: true },
      context,
    )
    return { settings: readSettings(after), changeId }
  }
