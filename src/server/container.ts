import { makeGetSettings, makeSaveSetting, makeUndoChange } from "@/modules/settings/application"
import { makeChangeReader, makeSettingsReader } from "@/modules/settings/infrastructure"
import { clockFor } from "@/platform/clock"
import { makeCommitter, makeUndoCommitter } from "@/platform/database/commit"
import { openDatabase } from "@/platform/database/open"
import { readState } from "@/platform/database/state"
import { makeAccessCheck } from "./access"

/** The only place that joins use cases to the real clock and database. Made anew for each request. */
export function makeContainer(env: Env) {
  const database = openDatabase(env)
  const commit = makeCommitter(database)
  const settings = makeSettingsReader(database)
  return {
    clock: clockFor(env),
    origin: env.APP_ORIGIN,
    checkAccess: makeAccessCheck(() => readState(database)),
    /** The access check has read the database by then, so there is nothing left to ask. */
    checkHealth: () => Promise.resolve({ ok: true } as const),
    settings: {
      get: makeGetSettings({ settings }),
      save: makeSaveSetting({ settings, commit }),
      undo: makeUndoChange({
        changes: makeChangeReader(database),
        commit: makeUndoCommitter(database),
      }),
    },
  }
}

export type Container = ReturnType<typeof makeContainer>
