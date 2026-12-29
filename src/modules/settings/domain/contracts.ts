import * as z from "zod"
import { contract } from "@/shared/contract"
import { id } from "@/shared/id"
import type { Done } from "@/modules/access/domain"
import { asksGoals } from "@/modules/money/domain"
import { definitions, settingKeys, type Settings } from "./definitions"
import { type CopyPage, ownTables } from "./export"
import type { Choice } from "./stored"
import type { Undone } from "./undo"

const anyChoice = z.strictObject({ key: z.enum(settingKeys), value: z.unknown() })

/** A setting that exists, with a value that its definition allows. */
const choice = z.custom<Choice>((given) => {
  const { success, data } = anyChoice.safeParse(given)
  return success && definitions[data.key].schema.safeParse(data.value).success
}, "This cannot be chosen.")

export const settingsContracts = {
  get: contract<Settings>()({
    method: "GET",
    path: "/api/settings/get",
    access: "unlocked",
    input: z.object({}),
  }),
  save: contract<{ settings: Settings; changeId: string | null }>()({
    method: "POST",
    path: "/api/settings/save",
    access: "unlocked",
    input: choice,
  }),
  undo: contract<Undone>()({
    method: "POST",
    path: "/api/settings/undo",
    access: "unlocked",
    input: z.object({ changeId: id, ...asksGoals }),
  }),
  /** Spends a fresh check for the permission to read everything on this device for ten minutes. */
  startExport: contract<Done>()({
    method: "POST",
    path: "/api/settings/start-export",
    access: "fresh",
    input: z.object({}),
  }),
  /** Needs that permission. Whoever is in the middle of a copy names the state it is of. */
  exportPage: contract<CopyPage>()({
    method: "GET",
    path: "/api/settings/export-page",
    access: "unlocked",
    input: z.object({
      table: z.enum(ownTables),
      after: z.string().max(100).optional(),
      revision: z.coerce.number().int().min(0).optional(),
    }),
  }),
}
