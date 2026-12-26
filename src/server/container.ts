import {
  makeAddPasskey,
  makeCodesSaved,
  makeFinishFresh,
  makeFinishRecovery,
  makeFinishSetUp,
  makeFinishSignIn,
  makeFinishUnlock,
  makeGetState,
  makeListDevices,
  makeListPasskeys,
  makeLock,
  makeNewCodes,
  makeRemovePasskey,
  makeReportTouch,
  makeSetPin,
  makeSignOut,
  makeSignOutDevice,
  makeStartAddPasskey,
  makeStartCheck,
  makeStartRecovery,
  makeStartSetUp,
  makeStartSignIn,
  makeUnlockWithPin,
} from "@/modules/access/application"
import {
  makeAccessReader,
  makeAccessStore,
  makePasskeyChecker,
  makeSessionReader,
} from "@/modules/access/infrastructure"
import {
  makeCloseAccount,
  makeGetEntries,
  makeGetEntry,
  makeGetLists,
  makeGetOftenBought,
  makeRemoveCategory,
  makeRemoveEntry,
  makeRemoveType,
  makeReopenAccount,
  makeReorder,
  makeSaveAccount,
  makeSaveCategory,
  makeSaveEntry,
  makeSavePerson,
  makeSaveType,
  makeShowCategory,
} from "@/modules/money/application"
import { makeMoneyReader } from "@/modules/money/infrastructure"
import { makeGetSettings, makeSaveSetting, makeUndoChange } from "@/modules/settings/application"
import { makeChangeReader, makeSettingsReader } from "@/modules/settings/infrastructure"
import { makeGetMoneySnapshot } from "@/modules/timeline/application"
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
  const money = makeMoneyReader(database)
  const secrets = makeSecrets(env.HMAC_KEY)
  const access = {
    access: makeAccessReader(database),
    store: makeAccessStore(database),
    passkeys: makePasskeyChecker(env.APP_ORIGIN),
    settings,
    money,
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
      startRecovery: makeStartRecovery(access),
      finishRecovery: makeFinishRecovery(access),
      startUnlock: makeStartCheck(access, "unlock"),
      finishUnlock: makeFinishUnlock(access),
      unlockWithPin: makeUnlockWithPin(access),
      lock: makeLock(access),
      signOut: makeSignOut(access),
      reportTouch: makeReportTouch(access),
      listDevices: makeListDevices(access),
      signOutDevice: makeSignOutDevice(access),
      listPasskeys: makeListPasskeys(access),
      startFresh: makeStartCheck(access, "fresh"),
      finishFresh: makeFinishFresh(access),
      setPin: makeSetPin(access),
      startAddPasskey: makeStartAddPasskey(access),
      addPasskey: makeAddPasskey(access),
      removePasskey: makeRemovePasskey(access),
      newCodes: makeNewCodes(access),
      codesSaved: makeCodesSaved(access),
    },
    settings: {
      get: makeGetSettings({ settings }),
      save: makeSaveSetting({ settings, commit }),
      undo: makeUndoChange({
        changes: makeChangeReader(database),
        commit: makeUndoCommitter(database),
      }),
    },
    money: {
      lists: makeGetLists({ money }),
      entries: makeGetEntries({ money }),
      entry: makeGetEntry({ money }),
      oftenBought: makeGetOftenBought({ money }),
      saveAccount: makeSaveAccount({ money, commit }),
      closeAccount: makeCloseAccount({ money, commit }),
      reopenAccount: makeReopenAccount({ money, commit }),
      reorder: makeReorder({ money, commit }),
      saveCategory: makeSaveCategory({ money, commit }),
      removeCategory: makeRemoveCategory({ money, commit }),
      showCategory: makeShowCategory({ money, commit }),
      savePerson: makeSavePerson({ money, commit }),
      saveEntry: makeSaveEntry({ money, commit }),
      removeEntry: makeRemoveEntry({ money, commit }),
      saveType: makeSaveType({ money, commit }),
      removeType: makeRemoveType({ money, commit }),
    },
    timeline: { moneySnapshot: makeGetMoneySnapshot({ money }) },
  }
}

export type Container = ReturnType<typeof makeContainer>
