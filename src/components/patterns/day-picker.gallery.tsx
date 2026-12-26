"use client"

import { type ComponentProps, useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import type { DateKey } from "@/shared/date"
import { DayPicker } from "./day-picker"

type Props = ComponentProps<typeof DayPicker>

function Days({ start, ...ahead }: { start: DateKey } & Pick<Props, "ahead">) {
  const [value, setValue] = useState(start)
  const [typed, onType] = useState<string>()
  return (
    <DayPicker
      {...{ typed, onType, ...ahead }}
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
    "A day to come": () => (
      <Days
        start="2027-01-03"
        ahead={{
          until: "2036-12-25",
          note: "A day ahead goes on your horizon instead.",
          error: "Choose a day within the next ten years.",
        }}
      />
    ),
  },
}
