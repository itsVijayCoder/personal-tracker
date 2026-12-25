"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { Switch } from "@/components/ui/switch"
import { Box } from "./box"
import { ChoiceRow } from "./choice-row"
import { RowIcon } from "./list-row"
import { SettingRow } from "./setting-row"

function Controls() {
  const [on, setOn] = useState(true)
  const [grouping, setGrouping] = useState<"indian" | "western">("indian")
  return (
    <Box>
      <SettingRow title="Hide amounts" control={<Switch checked={on} onCheckedChange={setOn} />} />
      <SettingRow
        title="Evening nudge"
        note="Only if nothing was added"
        control={<Switch checked={!on} onCheckedChange={() => undefined} />}
      />
      <SettingRow title="Morning nudge" control={<Switch disabled />} />
      <SettingRow
        title="Numbers"
        control={
          <ChoiceRow
            label="Numbers"
            value={grouping}
            onChange={setGrouping}
            options={[
              { value: "indian", label: "1,00,000" },
              { value: "western", label: "100,000" },
            ]}
          />
        }
      />
    </Box>
  )
}

export const settingRow: GalleryEntry = {
  name: "setting-row",
  states: {
    "With a control": Controls,
    "Opens more": () => (
      <Box>
        <SettingRow title="Locks after" value="1 minute" onPress={() => undefined} />
        <SettingRow
          lead={<RowIcon name="settings" />}
          title="Look"
          note="Day, blue sky"
          href="/gallery"
        />
      </Box>
    ),
  },
}
