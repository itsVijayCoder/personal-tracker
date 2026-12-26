"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { type IconName, iconNames } from "./icon"
import { IconGrid } from "./icon-grid"

function Icons() {
  const [value, setValue] = useState<IconName>("home")
  return <IconGrid label="Icon" value={value} onChange={setValue} icons={iconNames} />
}

export const iconGrid: GalleryEntry = {
  name: "icon-grid",
  states: { "One is chosen": Icons },
}
