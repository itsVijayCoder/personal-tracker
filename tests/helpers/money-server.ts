import { accessContracts } from "../../src/modules/access/domain"
import { decisionContracts } from "../../src/modules/decisions/domain"
import { moneyContracts } from "../../src/modules/money/domain"
import { settingsContracts } from "../../src/modules/settings/domain"
import { timelineContracts } from "../../src/modules/timeline/domain"
import { AppError } from "../../src/shared/errors"
import type { MoneyApp } from "../memory/money-app"
import { fakeServer, refuse } from "./fake-server"

/** What a use case throws goes out as the server would send it. */
export const answer =
  <I, O>(useCase: (input: I) => Promise<O>) =>
  (input: I): Promise<O | Response> =>
    useCase(input).catch((error: unknown) => {
      if (error instanceof AppError) return refuse(error.code, error.message, error.detail)
      throw error
    })

/** The network of a page with the real use cases of money behind it. */
export function moneyServer(app: MoneyApp) {
  const server = fakeServer()

  server.on(moneyContracts.lists, answer(app.lists))
  server.on(moneyContracts.oftenBought, answer(app.oftenBought))
  server.on(moneyContracts.saveAccount, answer(app.saveAccount))
  server.on(moneyContracts.closeAccount, answer(app.closeAccount))
  server.on(moneyContracts.reopenAccount, answer(app.reopenAccount))
  server.on(moneyContracts.reorder, answer(app.reorder))
  server.on(moneyContracts.saveType, answer(app.saveType))
  server.on(moneyContracts.removeType, answer(app.removeType))
  server.on(moneyContracts.saveCategory, answer(app.saveCategory))
  server.on(moneyContracts.removeCategory, answer(app.removeCategory))
  server.on(moneyContracts.showCategory, answer(app.showCategory))
  server.on(moneyContracts.saveBudget, answer(app.saveBudget))
  server.on(moneyContracts.saveGoal, answer(app.saveGoal))
  server.on(moneyContracts.endGoal, answer(app.endGoal))
  server.on(moneyContracts.reopenGoal, answer(app.reopenGoal))
  server.on(moneyContracts.correctGoals, answer(app.correctGoals))
  server.on(moneyContracts.savePerson, answer(app.savePerson))
  server.on(moneyContracts.settlePerson, answer(app.settlePerson))
  server.on(moneyContracts.saveLoanPlan, answer(app.saveLoanPlan))
  server.on(moneyContracts.moveToLoan, answer(app.moveToLoan))
  server.on(moneyContracts.endLoanPayment, answer(app.endLoanPayment))
  server.on(moneyContracts.entries, answer(app.entries))
  server.on(moneyContracts.entry, answer(app.entry))
  server.on(moneyContracts.month, answer(app.month))
  server.on(moneyContracts.history, answer(app.history))
  server.on(moneyContracts.account, answer(app.oneAccount))
  server.on(moneyContracts.category, answer(app.oneCategory))
  server.on(moneyContracts.saveEntry, answer(app.saveEntry))
  server.on(moneyContracts.removeEntry, answer(app.removeEntry))
  server.on(moneyContracts.checkBalance, answer(app.checkBalance))
  server.on(moneyContracts.payBill, answer(app.payBill))
  server.on(moneyContracts.reopenBill, answer(app.reopenBill))
  server.on(moneyContracts.confirmStatement, answer(app.confirmStatement))
  server.on(moneyContracts.lateCharges, answer(app.lateCharges))
  server.on(decisionContracts.putOff, answer(app.putOff))
  server.on(timelineContracts.home, answer(app.home))
  server.on(timelineContracts.moneySnapshot, answer(app.snapshot))
  server.on(timelineContracts.saveItem, answer(app.saveItem))
  server.on(timelineContracts.endItem, answer(app.endItem))
  server.on(timelineContracts.settle, answer(app.settle))
  server.on(timelineContracts.logUse, answer(app.logUse))
  server.on(accessContracts.finishMoneyStep, answer(app.finishMoneyStep))
  server.on(settingsContracts.undo, answer(app.undo))
  return server
}
