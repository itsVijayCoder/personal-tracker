import * as z from "zod"
import { contract } from "@/shared/contract"
import { id } from "@/shared/id"
import { accountInput } from "./account-input"
import { categoryInput } from "./category-input"
import type { MoneyLists } from "./lists"
import { reorderInput } from "./reorder-input"
import { typeInput } from "./type-input"

/** A row as the screen that asks has seen it. */
const seen = z.strictObject({ id, version: z.int().min(1) })
interface Saved {
  changeId: string | null
}

export const moneyContracts = {
  lists: contract<MoneyLists>()({
    method: "GET",
    path: "/api/money/lists",
    access: "unlocked",
    input: z.object({}),
  }),
  saveAccount: contract<Saved>()({
    method: "POST",
    path: "/api/money/save-account",
    access: "unlocked",
    input: accountInput,
  }),
  closeAccount: contract<Saved & { deleted: boolean }>()({
    method: "POST",
    path: "/api/money/close-account",
    access: "unlocked",
    // The account that takes over what this one was usually chosen for.
    input: seen.extend({ insteadId: id.nullable() }),
  }),
  reopenAccount: contract<Saved>()({
    method: "POST",
    path: "/api/money/reopen-account",
    access: "unlocked",
    input: seen,
  }),
  reorder: contract<Saved>()({
    method: "POST",
    path: "/api/money/reorder",
    access: "unlocked",
    input: reorderInput,
  }),
  saveCategory: contract<Saved & { moved: number }>()({
    method: "POST",
    path: "/api/money/save-category",
    access: "unlocked",
    input: categoryInput,
  }),
  removeCategory: contract<Saved & { deleted: boolean }>()({
    method: "POST",
    path: "/api/money/remove-category",
    access: "unlocked",
    input: seen,
  }),
  showCategory: contract<Saved>()({
    method: "POST",
    path: "/api/money/show-category",
    access: "unlocked",
    input: seen,
  }),
  saveType: contract<Saved>()({
    method: "POST",
    path: "/api/money/save-type",
    access: "unlocked",
    input: typeInput,
  }),
  removeType: contract<Saved>()({
    method: "POST",
    path: "/api/money/remove-type",
    access: "unlocked",
    input: seen,
  }),
}
