import { settingsContracts } from "@/modules/settings/domain"
import { defineRoute, defineTokenRoute } from "../define-route"

export const settingsRoutes = [
  defineRoute(settingsContracts.get, (use) => use.settings.get),
  defineRoute(settingsContracts.save, (use) => use.settings.save),
  defineRoute(settingsContracts.undo, (use) => use.settings.undo),
  defineTokenRoute(settingsContracts.startExport, (use) => use.settings.startExport),
  defineRoute(settingsContracts.exportPage, (use) => use.settings.exportPage),
]
