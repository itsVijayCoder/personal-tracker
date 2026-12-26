"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { CategoryGrid } from "./category-grid"

const options = [
  { value: "house", label: "House", icon: "home" },
  { value: "food", label: "Food", icon: "food" },
  { value: "groceries", label: "Groceries", icon: "groceries" },
  { value: "bills", label: "Bills", icon: "bills" },
  { value: "subscriptions", label: "Subscriptions", icon: "subscription" },
  { value: "kids", label: "Everything about school", icon: "kids" },
  { value: "other", label: "Other", icon: "other" },
] as const
type Value = (typeof options)[number]["value"]

function Categories({ start }: { start: Value | null }) {
  const [value, setValue] = useState(start)
  return (
    <CategoryGrid
      label="Category"
      value={value}
      onChange={setValue}
      options={options}
      onNew={() => {
        setValue(null)
      }}
    />
  )
}

export const categoryGrid: GalleryEntry = {
  name: "category-grid",
  states: {
    "Nothing yet": () => <Categories start={null} />,
    "One is chosen": () => <Categories start="food" />,
  },
}
