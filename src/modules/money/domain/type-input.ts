import * as z from "zod"
import { id } from "@/shared/id"
import { behaviours, type BehaviourId } from "./behaviours"
import { listIcons } from "./icons"
import type { MoneyLists } from "./lists"
import { nameInput, nameKey } from "./name"

export const behaviourInput = z.custom<BehaviourId>(
  (given) => behaviours.some((behaviour) => behaviour.id === given),
  "Choose how it behaves.",
)

/** A new type has version 0, and names its own id. */
export const typeInput = z.strictObject({
  id,
  version: z.int().min(0),
  name: nameInput,
  icon: z.enum(listIcons),
  behaviour: behaviourInput,
})
export type TypeInput = z.infer<typeof typeInput>

type Lists = Pick<MoneyLists, "accounts" | "types">

/** How many accounts have this type, closed ones too: their past depends on it as well. */
export const usesOfType = ({ accounts }: Pick<Lists, "accounts">, typeId: string): number =>
  accounts.filter((account) => account.typeId === typeId).length

export function typeProblems(
  input: TypeInput,
  lists: Lists,
): { name?: string; behaviour?: string } {
  const before = lists.types.find((type) => type.id === input.id)
  const isTaken = lists.types.some(
    (type) => type.id !== input.id && nameKey(type.name) === nameKey(input.name),
  )
  const isFixed = before !== undefined && usesOfType(lists, input.id) > 0
  return {
    ...(isTaken && { name: "You already have a type with that name." }),
    ...(isFixed &&
      before.behaviour !== input.behaviour && {
        behaviour: "This cannot change while accounts use it.",
      }),
  }
}
