"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { Keypad } from "./keypad"

function Writes() {
  const [keys, setKeys] = useState("")
  return (
    <>
      <p className="mb-2 min-h-6">{keys || "Press a key"}</p>
      <Keypad
        onKey={(key) => {
          setKeys((before) => (key === "back" ? before.slice(0, -1) : before + key))
        }}
      />
    </>
  )
}

export const keypad: GalleryEntry = { name: "keypad", states: { "At rest": Writes } }
