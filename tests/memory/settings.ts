import type { ChangeReader, SettingsReader } from "../../src/modules/settings/application"
import type { StoredSettings } from "../../src/modules/settings/domain"
import { invariant } from "../../src/shared/invariant"
import type { memoryStore } from "./store"

type AnyStore = Pick<ReturnType<typeof memoryStore>, "records">

export const memoryChangeReader = (store: AnyStore): ChangeReader => ({
  find: (id) => Promise.resolve(store.records().find((record) => record.id === id) ?? null),
})

export const memorySettingsReader = (
  store: Pick<ReturnType<typeof memoryStore<{ settings: StoredSettings }>>, "rows">,
): SettingsReader => ({
  row: () => {
    const [row] = store.rows("settings")
    invariant(row !== undefined, "a store without the row of settings")
    return Promise.resolve(row)
  },
})
