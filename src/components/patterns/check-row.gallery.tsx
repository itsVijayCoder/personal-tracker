"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { CheckRow } from "./check-row"

function Rows() {
  const [saved, setSaved] = useState(true)
  return (
    <>
      <CheckRow label="I have saved these" checked={saved} onChange={setSaved} />
      <CheckRow label="Not yet" checked={!saved} onChange={() => undefined} />
    </>
  )
}

export const checkRow: GalleryEntry = {
  name: "check-row",
  states: { "Ticked and not": Rows },
}
