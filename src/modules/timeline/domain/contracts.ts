import * as z from "zod"
import { contract } from "@/shared/contract"
import type { MoneySnapshot } from "./snapshot"

export const timelineContracts = {
  moneySnapshot: contract<MoneySnapshot>()({
    method: "GET",
    path: "/api/timeline/money-snapshot",
    access: "unlocked",
    input: z.object({}),
  }),
}
