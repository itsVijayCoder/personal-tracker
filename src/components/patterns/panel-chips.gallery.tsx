"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import type { DateKey } from "@/shared/date"
import { DayPicker } from "./day-picker"
import { Keypad } from "./keypad"
import { PanelChips } from "./panel-chips"

function Panels({ start }: { start: "when" | null }) {
  const [open, setOpen] = useState<"account" | "when" | null>(start)
  const [date, setDate] = useState<DateKey>("2026-12-25")
  const [typed, onType] = useState<string>()
  return (
    <PanelChips
      open={open}
      onOpen={setOpen}
      rest={<Keypad onKey={() => undefined} />}
      panels={[
        {
          id: "account",
          label: "Paid with",
          value: "Everyday card",
          width: 1.25,
          content: () => <p>The accounts.</p>,
        },
        {
          id: "when",
          label: "When",
          value: date === "2026-12-25" ? "Today" : date,
          width: 0.85,
          content: (close) => (
            <DayPicker
              {...{ typed, onType }}
              value={date}
              today="2026-12-25"
              onPick={setDate}
              onDone={close}
            />
          ),
        },
      ]}
    />
  )
}

export const panelChips: GalleryEntry = {
  name: "panel-chips",
  states: {
    "The keys at rest": () => <Panels start={null} />,
    "One is open": () => <Panels start="when" />,
  },
}
