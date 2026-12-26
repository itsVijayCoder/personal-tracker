"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { Button } from "@/components/ui/button"
import { ChipRow } from "./chip-row"
import { Icon } from "./icon"

const chips = ["Lunch", "Dinner", "Coffee", "Snacks", "Eating out"].map((name) => ({
  id: name,
  name,
}))

function Smaller() {
  const [value, setValue] = useState<string | null>("Lunch")
  return (
    <ChipRow label="Smaller categories of Food" chips={chips} value={value} onPress={setValue}>
      <Button variant="secondary" size="pill" className="text-sm">
        <Icon name="plus" />
        New
      </Button>
    </ChipRow>
  )
}

export const chipRow: GalleryEntry = { name: "chip-row", states: { "One is chosen": Smaller } }
