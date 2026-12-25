"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { ChoiceRow } from "./choice-row"

function Theme() {
  const [value, setValue] = useState<"auto" | "day" | "night">("auto")
  return (
    <ChoiceRow
      label="Theme"
      value={value}
      onChange={setValue}
      options={[
        { value: "auto", label: "Auto" },
        { value: "day", label: "Day" },
        { value: "night", label: "Night" },
      ]}
    />
  )
}

function Kind() {
  const [value, setValue] = useState<"money" | "health">("health")
  return (
    <ChoiceRow
      label="Kind"
      value={value}
      onChange={setValue}
      options={[
        { value: "money", label: "Money", icon: "money" },
        { value: "health", label: "Health", icon: "health" },
      ]}
    />
  )
}

export const choiceRow: GalleryEntry = {
  name: "choice-row",
  states: { "Three choices": Theme, "With icons": Kind },
}
