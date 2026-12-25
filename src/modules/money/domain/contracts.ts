import * as z from "zod"
import { contract } from "@/shared/contract"
import type { MoneyLists } from "./lists"

export const moneyContracts = {
  lists: contract<MoneyLists>()({
    method: "GET",
    path: "/api/money/lists",
    access: "unlocked",
    input: z.object({}),
  }),
}
