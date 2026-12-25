import * as z from "zod"
import { contract } from "@/shared/contract"
import { id } from "@/shared/id"

export const settingsContracts = {
  undo: contract<{ changeId: null }>()({
    method: "POST",
    path: "/api/settings/undo",
    access: "unlocked",
    input: z.object({ changeId: id }),
  }),
}
