import {
  makeAssumeBills,
  makeCheckBalance,
  makeCorrectGoals,
  makeCloseAccount,
  makeConfirmStatement,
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
  type MoneyReader,
} from "../../src/modules/money/application"
import { makeFinishMoneyStep } from "../../src/modules/access/application"
import type { FromGoal, ListedAccount } from "../../src/modules/money/domain"
import { type DecisionReader, makePutOff } from "../../src/modules/decisions/application"
import { type ChangeReader, makeUndoChange } from "../../src/modules/settings/application"
import { makeGetHome, makeGetMoneySnapshot } from "../../src/modules/timeline/application"
import type { AnyRows, Committer } from "../../src/shared/commit"
import type { UseCase } from "../../src/shared/use-case"
import { contextOf } from "../helpers/context"
import { inNoOrder } from "./in-no-order"
import { memoryMoneyReader } from "./money"
import { memoryChangeReader } from "./settings"
import { memoryDecisionReader } from "./decisions"
import { openMemory, type Start, type World } from "./world"

/* The use cases of money on any tables, and on those in memory. */

interface Ports extends World {
  money: MoneyReader
  changes: ChangeReader
  decisions: DecisionReader
  undoCommit: Committer<AnyRows>
}

/** Everything that a screen can do. Each call reads the revision anew, as a request does. */
export function appOn(ports: Ports) {
  /** When it happens. A test turns it on. */
  const { today, now } = contextOf()
  const clock = { today, now }
  const asked =
    <I, O>(useCase: UseCase<I, O>) =>
    async (input: I) =>
      useCase(input, contextOf({ ...clock, revision: await ports.revision() }))
  const lists = () => asked(makeGetLists(ports))({})
  return {
    ...ports,
    clock,
    lists,
    home: () => asked(makeGetHome(ports))({}),
    snapshot: () => asked(makeGetMoneySnapshot(ports))({}),
    account: async (name: string): Promise<ListedAccount> => {
      const found = (await lists()).accounts.find((one) => one.name === name)
      if (found === undefined) throw new Error(`no account ${name}`)
      return found
    },
    entries: asked(makeGetEntries(ports)),
    entry: asked(makeGetEntry(ports)),
    month: asked(makeGetMonth(ports)),
    history: asked(makeGetHistory(ports)),
    oneAccount: asked(makeGetAccount(ports)),
    oneCategory: asked(makeGetCategory(ports)),
    oftenBought: () => asked(makeGetOftenBought(ports))({}),
    saveAccount: asked(makeSaveAccount(ports)),
    closeAccount: asked(makeCloseAccount(ports)),
    reopenAccount: asked(makeReopenAccount(ports)),
    finishMoneyStep: asked(makeFinishMoneyStep(ports)),
    reorder: asked(makeReorder(ports)),
    saveType: asked(makeSaveType(ports)),
    removeType: asked(makeRemoveType(ports)),
    saveGoal: asked(makeSaveGoal(ports)),
    endGoal: asked(makeEndGoal(ports)),
    reopenGoal: asked(makeReopenGoal(ports)),
    correctGoals: asked(makeCorrectGoals(ports)),
    saveBudget: asked(makeSaveBudget(ports)),
    saveCategory: asked(makeSaveCategory(ports)),
    removeCategory: asked(makeRemoveCategory(ports)),
    savePerson: asked(makeSavePerson(ports)),
    settlePerson: asked(makeSettlePerson(ports)),
    saveLoanPlan: asked(makeSaveLoanPlan(ports)),
    moveToLoan: asked(makeMoveToLoan(ports)),
    endLoanPayment: asked(makeEndLoanPayment(ports)),
    saveEntry: asked(makeSaveEntry(ports)),
    removeEntry: asked(makeRemoveEntry(ports)),
    checkBalance: asked(makeCheckBalance(ports)),
    payBill: asked(makePayBill(ports)),
    reopenBill: asked(makeReopenBill(ports)),
    confirmStatement: asked(makeConfirmStatement(ports)),
    lateCharges: asked(makeGetLateCharges(ports)),
    makeStatements: () => asked(makeStatements(ports))({}),
    saveItem: asked(makeSaveItem(ports)),
    settle: asked(makeSettle(ports)),
    logUse: asked(makeLogUse(ports)),
    putOff: asked(makePutOff(ports)),
    assumeBills: () => asked(makeAssumeBills(ports))({}),
    endItem: asked(makeEndItem(ports)),
    showCategory: asked(makeShowCategory(ports)),
    undo: async ({
      changeId,
      fromGoals,
    }: {
      changeId: string | null
      fromGoals?: FromGoal[] | undefined
    }) =>
      asked(
        makeUndoChange({
          ...{ changes: ports.changes, commit: ports.undoCommit },
          follow: makeFollow(ports),
        }),
      )({
        changeId: changeId ?? "",
        fromGoals,
      }),
  }
}
export type MoneyApp = ReturnType<typeof appOn>

export const openMoney = (start: Start): Promise<MoneyApp> => {
  const world = openMemory(start)
  const memory = inNoOrder(world.memory)
  return Promise.resolve(
    appOn({
      ...world,
      money: memoryMoneyReader(memory),
      changes: memoryChangeReader(memory),
      decisions: memoryDecisionReader(memory),
      undoCommit: world.memory,
    }),
  )
}
