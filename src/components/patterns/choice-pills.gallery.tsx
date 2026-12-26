"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { Button } from "@/components/ui/button"
import { ChoicePills } from "./choice-pills"
import { Icon } from "./icon"

const types = [
  { value: "bank", label: "Bank account", icon: "bank" },
  { value: "card", label: "Credit card", icon: "card" },
  { value: "cash", label: "Cash", icon: "cash" },
  { value: "deposit", label: "A fixed deposit with a very long name", icon: "savings" },
] as const

function Types({ start }: { start: (typeof types)[number]["value"] | null }) {
  const [value, setValue] = useState(start)
  return (
    <ChoicePills label="Type" value={value} onChange={setValue} options={types}>
      <Button variant="secondary" size="pill">
        <Icon name="plus" />
        New type
      </Button>
    </ChoicePills>
  )
}

export const choicePills: GalleryEntry = {
  name: "choice-pills",
  states: {
    "One is chosen": () => <Types start="card" />,
    "Nothing yet": () => <Types start={null} />,
  },
}
