import { timelineContracts } from "@/modules/timeline/domain"
import { defineRoute } from "../define-route"

export const timelineRoutes = [
  defineRoute(timelineContracts.home, (use) => use.timeline.home),
  defineRoute(timelineContracts.moneySnapshot, (use) => use.timeline.moneySnapshot),
  defineRoute(timelineContracts.saveItem, (use) => use.timeline.saveItem),
  defineRoute(timelineContracts.endItem, (use) => use.timeline.endItem),
  defineRoute(timelineContracts.settle, (use) => use.timeline.settle),
  defineRoute(timelineContracts.logUse, (use) => use.timeline.logUse),
]
