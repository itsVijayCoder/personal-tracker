import {
  makeAddPasskey,
  makeClearExpired,
  makeCodesSaved,
  makeFinishFresh,
  makeFinishMoneyStep,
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
  makeStartExport,
  makeStartRecovery,
  makeStartSetUp,
  makeStartSignIn,
  makeUnlockWithPin,
} from "@/modules/access/application"
import {
  makeAccessReader,
  makeAccessStore,
  makeExpiredStore,
  makePasskeyChecker,
  makeSessionReader,
} from "@/modules/access/infrastructure"
import {
  makeAssumeBills,
  makeCheckBalance,
  makeCloseAccount,
  makeConfirmStatement,
  makeCorrectGoals,
  makeEndGoal,
  makeEndItem,
  makeFollow,
  makeGetAccount,
  makeGetCategory,
  makeGetEntries,
  makeGetEntry,
  makeGetLateCharges,
  makeGetHistory,
  makeGetLists,
  makeGetMonth,
  makeGetOftenBought,
  makeLogUse,
  makePayBill,
  makeRemoveCategory,
  makeRemoveEntry,
  makeRemoveType,
  makeReopenAccount,
  makeReopenBill,
  makeReopenGoal,
  makeReorder,
  makeSaveAccount,
  makeSaveBudget,
  makeSaveCategory,
  makeSaveEntry,
  makeSaveGoal,
  makeSaveItem,
  makeSavePerson,
  makeSaveType,
  makeSettle,
  makeSettlePerson,
  makeSaveLoanPlan,
  makeEndLoanPayment,
  makeMoveToLoan,
  makeShowCategory,
  makeStatements,
} from "@/modules/money/application"
import { makePutOff } from "@/modules/decisions/application"
import { makeDecisionReader } from "@/modules/decisions/infrastructure"
import { makeMoneyReader } from "@/modules/money/infrastructure"
import {
  makeClearUndo,
  makeGetExportPage,
  makeGetSettings,
  makeSaveSetting,
  makeUndoChange,
} from "@/modules/settings/application"
import {
  makeChangeCleaner,
  makeChangeReader,
  makeExportReader,
  makeSettingsReader,
} from "@/modules/settings/infrastructure"
import { makeGetHome, makeGetMoneySnapshot } from "@/modules/timeline/application"
import { clockFor } from "@/platform/clock"
import { makeSecrets } from "@/platform/crypto"
import { makeCommitter, makeUndoCommitter } from "@/platform/database/commit"
import { openDatabase } from "@/platform/database/open"
import { makeQuietJobs } from "@/platform/database/quiet-jobs"
import { readState } from "@/platform/database/state"
import { todayIn } from "@/shared/date"
import type { Context } from "@/shared/use-case"
import { makeAccessCheck } from "./access"

/**
 * What rests on the database alone. Made once, when the Worker starts: its statements are written
 * then, and not in the processor time of a request.
 */
export function makeStores(env: Pick<Env, "DB">) {
  const database = openDatabase(env)
  return {
    readState: () => readState(database),
    quietJobs: makeQuietJobs(database),
    readSession: makeSessionReader(database),
    access: makeAccessReader(database),
    store: makeAccessStore(database),
    expired: makeExpiredStore(database),
    settings: makeSettingsReader(database),
    money: makeMoneyReader(database),
    decisions: makeDecisionReader(database),
    changes: makeChangeReader(database),
    oldChanges: makeChangeCleaner(database),
    exported: makeExportReader(database),
    commit: makeCommitter(database),
    commitUndo: makeUndoCommitter(database),
  }
}

export type Stores = ReturnType<typeof makeStores>

/**
 * The only place that joins use cases to the real clock, secrets and database. Made anew for each
 * request, as Cloudflare can change a secret while a Worker goes on running. Only a test that does
 * not look at time leaves out the stores.
 */
export function makeContainer(env: Env, stores: Stores = makeStores(env)) {
  const { settings, money, decisions, commit } = stores
  const secrets = makeSecrets(env.HMAC_KEY)
  const access = { ...stores, passkeys: makePasskeyChecker(env.APP_ORIGIN), secrets }
  return {
    clock: clockFor(env),
    origin: env.APP_ORIGIN,
    checkAccess: makeAccessCheck({ hash: secrets.hash, read: stores.readSession }),
    /** What the access check gives a request, for a scheduled job, which nobody sent. */
    readContext: async (now: number): Promise<Context> => {
      const state = await stores.readState()
      return { ...state, now, today: todayIn(now, state.timeZone), deviceId: null, grant: null }
    },
    quietJobs: stores.quietJobs,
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
      finishMoneyStep: makeFinishMoneyStep(stores),
      /** For the scheduled job. No route leads to it. */
      clearExpired: makeClearExpired(stores),
    },
    settings: {
      get: makeGetSettings({ settings }),
      save: makeSaveSetting({ settings, commit }),
      undo: makeUndoChange({
        ...{ changes: stores.changes, commit: stores.commitUndo },
        follow: makeFollow({ money }),
      }),
      startExport: makeStartExport(access),
      exportPage: makeGetExportPage(stores),
      /** For the scheduled job. No route leads to it. */
      clearUndo: makeClearUndo(stores),
    },
    money: {
      lists: makeGetLists({ money }),
      entries: makeGetEntries({ money }),
      entry: makeGetEntry({ money }),
      month: makeGetMonth({ money }),
      history: makeGetHistory({ money }),
      account: makeGetAccount({ money }),
      category: makeGetCategory({ money }),
      oftenBought: makeGetOftenBought({ money }),
      saveAccount: makeSaveAccount({ money, commit }),
      closeAccount: makeCloseAccount({ money, commit }),
      reopenAccount: makeReopenAccount({ money, commit }),
      reorder: makeReorder({ money, commit }),
      saveCategory: makeSaveCategory({ money, commit }),
      saveBudget: makeSaveBudget({ money, commit }),
      saveGoal: makeSaveGoal({ money, commit }),
      endGoal: makeEndGoal({ money, commit }),
      reopenGoal: makeReopenGoal({ money, commit }),
      correctGoals: makeCorrectGoals({ money, commit }),
      removeCategory: makeRemoveCategory({ money, commit }),
      showCategory: makeShowCategory({ money, commit }),
      savePerson: makeSavePerson({ money, commit }),
      settlePerson: makeSettlePerson({ money, commit }),
      saveLoanPlan: makeSaveLoanPlan({ money, commit }),
      moveToLoan: makeMoveToLoan({ money, commit }),
      endLoanPayment: makeEndLoanPayment({ money, commit }),
      saveEntry: makeSaveEntry({ money, commit }),
      removeEntry: makeRemoveEntry({ money, commit }),
      checkBalance: makeCheckBalance({ money, commit }),
      payBill: makePayBill({ money, commit }),
      reopenBill: makeReopenBill({ money, commit }),
      confirmStatement: makeConfirmStatement({ money, commit }),
      lateCharges: makeGetLateCharges({ money }),
      /** For the scheduled job, after `assumeBills`. No route leads to it. */
      makeStatements: makeStatements({ money, commit }),
      saveType: makeSaveType({ money, commit }),
      removeType: makeRemoveType({ money, commit }),
    },
    decisions: {
      putOff: makePutOff({ decisions, commit }),
    },
    timeline: {
      home: makeGetHome({ money }),
      moneySnapshot: makeGetMoneySnapshot({ money }),
      saveItem: makeSaveItem({ money, commit }),
      endItem: makeEndItem({ money, commit }),
      settle: makeSettle({ money, commit }),
      logUse: makeLogUse({ money, commit }),
      /** For the scheduled job. No route leads to it. */
      assumeBills: makeAssumeBills({ money, commit }),
    },
  }
}

/** An address that belongs to nobody, by RFC 2606. */
export const nowhere = "https://nowhere.example"

/** The real container and `commit`, with nothing behind them but one made-up row, for `runAhead`. */
export function makeNowhere() {
  const statement = {
    raw: () => Promise.resolve([[0, 0, "UTC"]]),
    run: () => Promise.resolve({ results: [] }),
  }
  const DB = {
    prepare: () => ({ bind: () => statement }),
    batch: () => Promise.resolve([]),
  } as unknown as D1Database
  // Every request makes all use cases, so what does that is run once before the first one.
  const stores = makeStores({ DB })
  const use = makeContainer(
    { DB, APP_ORIGIN: nowhere, HMAC_KEY: "", SET_UP_CODE: "", ENVIRONMENT: "production" },
    stores,
  )
  return { passkeys: makePasskeyChecker(nowhere), commit: stores.commitUndo, use }
}

export type Container = ReturnType<typeof makeContainer>
