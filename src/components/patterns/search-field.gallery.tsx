"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { SearchField } from "./search-field"

function Search({ start }: { start: string }) {
  const [value, setValue] = useState(start)
  return (
    <SearchField
      label="Search entries"
      placeholder="Shop, category or amount"
      value={value}
      onChange={setValue}
    />
  )
}

export const searchField: GalleryEntry = {
  name: "search-field",
  states: { Empty: () => <Search start="" />, Typed: () => <Search start="food" /> },
}
