import * as z from "zod"
import { contract } from "@/shared/contract"
import { id } from "@/shared/id"
import { definitions, settingKeys, type Settings } from "./definitions"
import type { Choice } from "./stored"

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
  undo: contract<{ changeId: null }>()({
    method: "POST",
    path: "/api/settings/undo",
    access: "unlocked",
    input: z.object({ changeId: id }),
  }),
}
