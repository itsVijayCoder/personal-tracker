"use client"

import { shownCategories } from "../domain"
import { useLists } from "./use-lists"

const count = (many: number, one: string, more: string) => `${many} ${many === 1 ? one : more}`

/** What there is, as in "9 accounts, 17 categories". Undefined while nobody knows. */
export function useListsInWords(): string | undefined {
  const lists = useLists()
  if (lists.is !== "there") return undefined
  const { accounts, categories } = lists.data
  const open = accounts.filter(({ closed }) => !closed)
  const main = shownCategories(categories)
  return `${count(open.length, "account", "accounts")}, ${count(main.length, "category", "categories")}`
}
