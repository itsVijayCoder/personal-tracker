import {
  makeFinishSetUp,
  makeFinishSignIn,
  makeGetState,
  makeStartSetUp,
  makeStartSignIn,
} from "@/modules/access/application"
import {
  makeAccessReader,
  makePasskeyChecker,
  makeSessionReader,
} from "@/modules/access/infrastructure"
import { makeGetSettings, makeSaveSetting, makeUndoChange } from "@/modules/settings/application"
import { makeChangeReader, makeSettingsReader } from "@/modules/settings/infrastructure"
import { clockFor } from "@/platform/clock"
import { makeSecrets } from "@/platform/crypto"
import { makeCommitter, makeUndoCommitter } from "@/platform/database/commit"
import { openDatabase } from "@/platform/database/open"
import { makeAccessCheck } from "./access"

/** The only place that joins use cases to the real clock and database. Made anew for each request. */
export function makeContainer(env: Env) {
  const database = openDatabase(env)
  const commit = makeCommitter(database)
  const settings = makeSettingsReader(database)
  const secrets = makeSecrets(env.HMAC_KEY)
  const access = {
    access: makeAccessReader(database),
    passkeys: makePasskeyChecker(env.APP_ORIGIN),
    settings,
    secrets,
    commit,
  }
  return {
    clock: clockFor(env),
    origin: env.APP_ORIGIN,
    checkAccess: makeAccessCheck({ hash: secrets.hash, read: makeSessionReader(database) }),
    /** The access check has read the database by then, so there is nothing left to ask. */
    checkHealth: () => Promise.resolve({ ok: true } as const),
    access: {
      getState: makeGetState(access),
      startSetUp: makeStartSetUp({ ...access, setUpCode: env.SET_UP_CODE }),
      finishSetUp: makeFinishSetUp(access),
      startSignIn: makeStartSignIn(access),
      finishSignIn: makeFinishSignIn(access),
    },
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
