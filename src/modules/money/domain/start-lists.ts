import { newId } from "@/shared/id"
import { startTypes } from "./behaviours"
import type { ListIcon } from "./icons"
import { nameKey } from "./name"
import type { AccountType, Category, StarterKey } from "./stored"

type Start = readonly (readonly [key: StarterKey, name: string, icon: ListIcon])[]
const categories: Readonly<Record<Category["kind"], Start>> = {
  out: [
    ["house", "House", "home"],
    ["food", "Food", "food"],
    ["groceries", "Groceries", "groceries"],
    ["bills", "Bills", "bills"],
    ["subscriptions", "Subscriptions", "subscription"],
    ["shopping", "Shopping", "shopping"],
    ["travel", "Travel", "travel"],
    ["fun", "Fun", "ticket"],
    ["health", "Health", "care"],
    ["other", "Other", "other"],
  ],
  in: [
    ["salary", "Salary", "bank"],
    ["freelance", "Freelance", "learn"],
    ["bonus", "Bonus", "star"],
    ["interest", "Interest", "chart"],
    ["gift", "Gift", "gift"],
    ["sold", "Sold", "shopping"],
    ["other-income", "Other income", "other"],
  ],
}

const named = (name: string, position: number) => ({
  id: newId(),
  version: 0,
  updatedAt: 0,
  name,
  nameKey: nameKey(name),
  position,
})

/** What every new owner gets, to rename, reorder and add to. */
export const startLists = (): { types: AccountType[]; categories: Category[] } => ({
  types: startTypes.map(({ name, ...type }, position) => ({ ...named(name, position), ...type })),
  categories: (["out", "in"] as const).flatMap((kind) =>
    categories[kind].map(([starter, name, icon], position) => ({
      ...named(name, position),
      kind,
      parentId: null,
      icon,
      hidden: false,
      budget: null,
      starter,
    })),
  ),
})
