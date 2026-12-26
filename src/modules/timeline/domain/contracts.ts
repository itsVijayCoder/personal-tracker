import * as z from "zod"
import { contract } from "@/shared/contract"
import { id } from "@/shared/id"
import { itemInput } from "./item-input"
import type { MoneySnapshot } from "./snapshot"

/** What was stored, for Undo. Null when there was nothing to do. */
interface Saved {
  changeId: string | null
}

export const timelineContracts = {
  moneySnapshot: contract<MoneySnapshot>()({
    method: "GET",
    path: "/api/timeline/money-snapshot",
    access: "unlocked",
    input: z.object({}),
  }),
  saveItem: contract<Saved>()({
    method: "POST",
    path: "/api/timeline/save-item",
    access: "unlocked",
    input: itemInput,
  }),
  endItem: contract<Saved & { deleted: boolean }>()({
    method: "POST",
    path: "/api/timeline/end-item",
    access: "unlocked",
    input: z.strictObject({ id, version: z.int().min(1) }),
  }),
}
