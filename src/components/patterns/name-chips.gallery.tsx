"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { FormField } from "./form-field"
import { NameChips } from "./name-chips"

function Smaller({ start }: { start: readonly string[] }) {
  const [names, setNames] = useState(start)
  const [typed, setTyped] = useState("")
  return (
    <FormField label="Smaller categories inside it">
      <NameChips
        names={names.map((name) => ({ id: name, name }))}
        typed={typed}
        onType={setTyped}
        onAdd={() => {
          setNames([...names.filter((name) => name !== typed), typed])
          setTyped("")
        }}
        onRemove={(id) => {
          setNames(names.filter((name) => name !== id))
        }}
        placeholder={names.length > 0 ? "Add one" : "Vet"}
      />
    </FormField>
  )
}

export const nameChips: GalleryEntry = {
  name: "name-chips",
  states: {
    "A few": () => <Smaller start={["Lunch", "Dinner", "Lunch with a long name on a trip"]} />,
    "None yet": () => <Smaller start={[]} />,
  },
}
