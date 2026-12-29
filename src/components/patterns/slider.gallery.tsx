"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { Slider } from "./slider"

function Extra({ start }: { start: number }) {
  const [value, setValue] = useState(start)
  return (
    <Slider
      label="Extra each month"
      value={value}
      max={20_000}
      step={1_000}
      onChange={setValue}
      valueText={`${value} rupees`}
    />
  )
}

export const slider: GalleryEntry = {
  name: "slider",
  states: {
    "At nothing": () => <Extra start={0} />,
    Between: () => <Extra start={5_000} />,
    "At its end": () => <Extra start={20_000} />,
  },
}
