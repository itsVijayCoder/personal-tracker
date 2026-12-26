"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import type { DateKey } from "@/shared/date"
import { DayPicker } from "./day-picker"

function Days({ start }: { start: DateKey }) {
  const [value, setValue] = useState(start)
  const [typed, onType] = useState<string>()
  return (
    <DayPicker
      {...{ typed, onType }}
      value={value}
      today="2026-12-25"
      onPick={setValue}
      onDone={() => undefined}
    />
  )
}

export const dayPicker: GalleryEntry = {
  name: "day-picker",
  states: {
    Today: () => <Days start="2026-12-25" />,
    "A day further back": () => <Days start="2026-11-30" />,
  },
}
