"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { AddName } from "./add-name"

function One() {
  const [typed, setTyped] = useState("")
  return (
    <div className="flex">
      <AddName
        label="Smaller category"
        placeholder="Vet"
        typed={typed}
        onType={setTyped}
        onAdd={() => {
          setTyped("")
        }}
      />
    </div>
  )
}

export const addName: GalleryEntry = { name: "add-name", states: { "One more": One } }
