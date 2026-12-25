import type { ChangeReader } from "../../src/modules/settings/application"
import type { memoryStore } from "./store"

type AnyStore = Pick<ReturnType<typeof memoryStore>, "records">

export const memoryChangeReader = (store: AnyStore): ChangeReader => ({
  find: (id) => Promise.resolve(store.records().find((record) => record.id === id) ?? null),
})
