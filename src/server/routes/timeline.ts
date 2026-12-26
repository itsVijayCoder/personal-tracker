import { timelineContracts } from "@/modules/timeline/domain"
import { defineRoute } from "../define-route"

export const timelineRoutes = [
  defineRoute(timelineContracts.moneySnapshot, (use) => use.timeline.moneySnapshot),
]
