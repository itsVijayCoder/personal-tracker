import { decisionContracts } from "@/modules/decisions/domain"
import { defineRoute } from "../define-route"

export const decisionRoutes = [defineRoute(decisionContracts.putOff, (use) => use.decisions.putOff)]
