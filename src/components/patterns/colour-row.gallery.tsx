"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { ColourRow } from "./colour-row"
import type { Colour } from "./colours"

function Colours() {
  const [value, setValue] = useState<Colour>("blue")
  return <ColourRow label="Colour" value={value} onChange={setValue} />
}

export const colourRow: GalleryEntry = {
  name: "colour-row",
  states: { "One is chosen": Colours },
}
