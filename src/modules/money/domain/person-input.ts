import * as z from "zod"
import { id } from "@/shared/id"
import type { MoneyLists } from "./lists"
import { nameInput, nameKey } from "./name"

/** Somebody new to lend to or borrow from, who names their own id. */
export const personInput = z.strictObject({ id, name: nameInput })
export type PersonInput = z.infer<typeof personInput>

/** The person who has this name already, however it is written. */
export const personCalled = (name: string, { people }: Pick<MoneyLists, "people">) =>
  people.find((one) => nameKey(one.name) === nameKey(name))
