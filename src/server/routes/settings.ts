import { settingsContracts } from "@/modules/settings/domain"
import { defineRoute } from "../define-route"

export const settingsRoutes = [defineRoute(settingsContracts.undo, (use) => use.settings.undo)]
