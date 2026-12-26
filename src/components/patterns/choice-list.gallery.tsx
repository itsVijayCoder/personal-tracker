"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { ChoiceList } from "./choice-list"

const options = [
  { value: "now", label: "Money I can spend", note: "Counts in safe to spend" },
  { value: "later", label: "Money set aside", note: "Yours, but never counted as safe to spend" },
] as const

function Behaviours() {
  const [value, setValue] = useState<"now" | "later">("now")
  return <ChoiceList label="How it behaves" value={value} onChange={setValue} options={options} />
}

export const choiceList: GalleryEntry = {
  name: "choice-list",
  states: { "One is chosen": Behaviours },
}
