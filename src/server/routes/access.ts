import { accessContracts } from "@/modules/access/domain"
import { defineRoute, defineTokenRoute } from "../define-route"

export const accessRoutes = [
  defineRoute(accessContracts.state, (use) => use.access.getState),
  defineTokenRoute(accessContracts.startSetUp, (use) => use.access.startSetUp),
  defineTokenRoute(accessContracts.finishSetUp, (use) => use.access.finishSetUp),
  defineRoute(accessContracts.startSignIn, (use) => use.access.startSignIn),
  defineTokenRoute(accessContracts.finishSignIn, (use) => use.access.finishSignIn),
]
