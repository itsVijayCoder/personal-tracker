import { accessContracts } from "@/modules/access/domain"
import { defineTokenRoute } from "../define-route"

export const accessRoutes = [
  defineTokenRoute(accessContracts.startSetUp, (use) => use.access.startSetUp),
  defineTokenRoute(accessContracts.finishSetUp, (use) => use.access.finishSetUp),
]
