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

const shortcuts = [
  { id: "pay", name: "Pay Everyday card", icon: "card" },
  { id: "cash", name: "Take out cash", icon: "cash" },
] as const

export const chipRow: GalleryEntry = {
  name: "chip-row",
  states: {
    "One is chosen": Smaller,
    "Each does something": () => (
      <ChipRow label="Shortcuts" chips={shortcuts} onPress={() => undefined} />
    ),
  },
}
