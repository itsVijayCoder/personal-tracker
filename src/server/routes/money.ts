import { moneyContracts } from "@/modules/money/domain"
import { defineRoute } from "../define-route"

export const moneyRoutes = [
  defineRoute(moneyContracts.lists, (use) => use.money.lists),
  defineRoute(moneyContracts.oftenBought, (use) => use.money.oftenBought),
  defineRoute(moneyContracts.saveAccount, (use) => use.money.saveAccount),
  defineRoute(moneyContracts.closeAccount, (use) => use.money.closeAccount),
  defineRoute(moneyContracts.reopenAccount, (use) => use.money.reopenAccount),
  defineRoute(moneyContracts.reorder, (use) => use.money.reorder),
  defineRoute(moneyContracts.saveCategory, (use) => use.money.saveCategory),
  defineRoute(moneyContracts.removeCategory, (use) => use.money.removeCategory),
  defineRoute(moneyContracts.showCategory, (use) => use.money.showCategory),
  defineRoute(moneyContracts.savePerson, (use) => use.money.savePerson),
  defineRoute(moneyContracts.entries, (use) => use.money.entries),
  defineRoute(moneyContracts.month, (use) => use.money.month),
  defineRoute(moneyContracts.history, (use) => use.money.history),
  defineRoute(moneyContracts.entry, (use) => use.money.entry),
  defineRoute(moneyContracts.saveEntry, (use) => use.money.saveEntry),
  defineRoute(moneyContracts.removeEntry, (use) => use.money.removeEntry),
  defineRoute(moneyContracts.checkBalance, (use) => use.money.checkBalance),
  defineRoute(moneyContracts.payBill, (use) => use.money.payBill),
  defineRoute(moneyContracts.reopenBill, (use) => use.money.reopenBill),
  defineRoute(moneyContracts.confirmStatement, (use) => use.money.confirmStatement),
  defineRoute(moneyContracts.lateCharges, (use) => use.money.lateCharges),
  defineRoute(moneyContracts.saveType, (use) => use.money.saveType),
  defineRoute(moneyContracts.removeType, (use) => use.money.removeType),
]
