import { settingsContracts } from "@/modules/settings/domain"
import { defineRoute } from "../define-route"

export const settingsRoutes = [
  defineRoute(settingsContracts.get, (use) => use.settings.get),
  defineRoute(settingsContracts.save, (use) => use.settings.save),
  defineRoute(settingsContracts.undo, (use) => use.settings.undo),
]
