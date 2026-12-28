"use client"

import type { MoneyLists } from "../domain"
import { OneCategory } from "./later"
import { OnePage } from "./one-page"

function find({ categories, ...lists }: MoneyLists, id: string) {
  const asked = categories.find((one) => one.id === id)
  // A smaller one is seen inside the one that it is in.
  const category = categories.find((one) => one.id === (asked?.parentId ?? id))
  if (category === undefined) return null
  const content = <OneCategory key={id} category={category} lists={{ ...lists, categories }} />
  return { name: category.name, icon: category.icon ?? "other", content }
}

const missing = {
  text: "This category is not there.",
  ...{ href: "/settings/categories", label: "See all categories" },
}

/** One category, month by month. */
export const CategoryScreen = () => (
  <OnePage title="Category" back="/money" {...{ find, missing }} />
)
