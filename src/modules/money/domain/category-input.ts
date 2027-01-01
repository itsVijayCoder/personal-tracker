import * as z from "zod"
import { id } from "@/shared/id"
import { budgetAmount } from "./budget"
import { listIcons } from "./icons"
import type { ListedCategory } from "./lists"
import { nameInput, nameKey } from "./name"
import type { StarterKey } from "./stored"

/**
 * A main category with the smaller ones inside it, in their order. One that is left out is removed.
 * A new one has version 0, and names its own id.
 */
export const categoryInput = z.strictObject({
  id,
  version: z.int().min(0),
  kind: z.enum(["out", "in"]),
  name: nameInput,
  icon: z.enum(listIcons),
  /** For a month. Null for none, as income always has. */
  budget: budgetAmount,
  smaller: z.array(z.strictObject({ id, name: nameInput })).max(50, "Use 50 at most."),
})
export type CategoryInput = z.infer<typeof categoryInput>

export const isInside =
  "A smaller category is changed inside its main one, and has none of its own."

/** Where an entry goes that fits nowhere else, so these are never hidden, whatever they are called. */
const always: readonly (StarterKey | null)[] = ["other", "other-income"]
export const alwaysStays = ({ starter }: Pick<ListedCategory, "starter">): boolean =>
  always.includes(starter)

/** Where the count of the entries in a category stops. Above it, only that there are many matters. */
export const manyUses = 50

type Categories = readonly ListedCategory[]

/** The main ones that can be chosen, of both kinds. */
export const shownCategories = (categories: Categories): Categories =>
  categories.filter(({ parentId, hidden }) => parentId === null && !hidden)

export const smallerOf = (categories: Categories, mainId: string): Categories =>
  categories.filter(({ parentId }) => parentId === mainId)

/** Whether entries or bills are in it or in one of its smaller ones. Then it is hidden, not deleted. */
export const isUsedCategory = (categories: Categories, mainId: string): boolean =>
  categories.some(
    ({ id: own, parentId, uses }) => uses > 0 && (own === mainId || parentId === mainId),
  )

export function categoryProblems(
  input: CategoryInput,
  categories: Categories,
): { name?: string; smaller?: string; budget?: string } {
  const before = categories.find((one) => one.id === input.id)
  if (before !== undefined && before.parentId !== null) {
    return { name: isInside }
  }
  if (before !== undefined && before.kind !== input.kind) {
    return { name: "A category stays with expenses or with income." }
  }
  const isTaken = categories.some(
    (one) =>
      one.id !== input.id &&
      one.kind === input.kind &&
      one.parentId === null &&
      !one.hidden &&
      nameKey(one.name) === nameKey(input.name),
  )
  const smaller = smallerProblem(input, categories)
  return {
    ...(isTaken && { name: "You already have a category with that name." }),
    ...(smaller !== null && { smaller }),
    ...(input.kind === "in" &&
      input.budget !== null && { budget: "Only expense categories have a budget." }),
  }
}

function smallerProblem({ id: own, kind, smaller }: CategoryInput, categories: Categories) {
  if (kind === "in" && smaller.length > 0) return "Only expense categories have smaller ones."
  const isElsewhere = smaller.some(
    (one) =>
      one.id === own || categories.some((other) => other.id === one.id && other.parentId !== own),
  )
  if (isElsewhere) return "That category is somewhere else already."
  const names = new Set(smaller.map(({ name }) => nameKey(name)))
  if (names.size < smaller.length) return "Two smaller categories have one name."

  // The database compares names after each row, so a name has to be free before it is given away.
  const stillNamed = smaller.find(({ id: taker, name }) =>
    categories.some(
      (other) =>
        other.id !== taker &&
        nameKey(other.name) === nameKey(name) &&
        smaller.some((kept) => kept.id === other.id),
    ),
  )
  return stillNamed === undefined
    ? null
    : `${stillNamed.name} is still the name of another one. Rename one at a time.`
}
