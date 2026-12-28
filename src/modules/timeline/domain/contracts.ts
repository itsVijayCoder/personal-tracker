import * as z from "zod"
import { contract } from "@/shared/contract"
import { id } from "@/shared/id"
import type { EntrySaved } from "@/modules/money/domain"
import { saveItemInput } from "./item-input"
import { settleInput } from "./settle-input"
import type { Home } from "./home"
import type { MoneySnapshot } from "./snapshot"
import { useInput } from "./uses"

/** What was stored, for Undo. Null when there was nothing to do. */
interface Saved {
  changeId: string | null
}

export const timelineContracts = {
  /** The one read behind the page that is opened every day. */
  home: contract<Home>()({
    method: "GET",
    path: "/api/home",
    access: "unlocked",
    input: z.object({}),
  }),
  moneySnapshot: contract<MoneySnapshot>()({
    method: "GET",
    path: "/api/timeline/money-snapshot",
    access: "unlocked",
    input: z.object({}),
  }),
  saveItem: contract<EntrySaved>()({
    method: "POST",
    path: "/api/timeline/save-item",
    access: "unlocked",
    // With the entry that it repeats, where that is of today.
    input: saveItemInput,
  }),
  endItem: contract<Saved & { deleted: boolean }>()({
    method: "POST",
    path: "/api/timeline/end-item",
    access: "unlocked",
    input: z.strictObject({ id, version: z.int().min(1) }),
  }),
  settle: contract<EntrySaved>()({
    method: "POST",
    path: "/api/timeline/settle",
    access: "unlocked",
    input: settleInput,
  }),
  logUse: contract<Saved>()({
    method: "POST",
    path: "/api/timeline/log-use",
    access: "unlocked",
    input: useInput,
  }),
}
