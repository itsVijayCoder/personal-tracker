import { moneyContracts } from "@/modules/money/domain"
import { defineRoute } from "../define-route"

export const moneyRoutes = [defineRoute(moneyContracts.lists, (use) => use.money.lists)]
