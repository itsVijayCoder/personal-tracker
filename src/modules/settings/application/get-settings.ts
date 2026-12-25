import type { UseCase } from "@/shared/use-case"
import { readSettings, type Settings } from "../domain"
import type { SettingsReader } from "./ports"

export const makeGetSettings =
  (ports: { settings: SettingsReader }): UseCase<unknown, Settings> =>
  async () =>
    readSettings(await ports.settings.row())
