"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { Stepper } from "./stepper"

function Weight({ start }: { start: number }) {
  const [value, setValue] = useState(start)
  return (
    <Stepper
      label="Weight"
      value={value}
      onChange={setValue}
      min={20}
      max={400}
      step={0.1}
      unit="kg"
      format={(kg) => kg.toFixed(1)}
    />
  )
}

function Sleep() {
  const [value, setValue] = useState(7.25)
  return (
    <Stepper
      label="Sleep"
      value={value}
      onChange={setValue}
      min={0}
      max={24}
      step={0.25}
      format={(hours) => `${Math.floor(hours)} h ${(hours % 1) * 60 || ""}`.trim()}
    />
  )
}

export const stepper: GalleryEntry = {
  name: "stepper",
  states: {
    "With a unit": () => <Weight start={78.4} />,
    "In its own words": Sleep,
    "At its limit": () => <Weight start={400} />,
  },
}
