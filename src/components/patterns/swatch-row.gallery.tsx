"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import type { Look } from "@/shared/look"
import { Box } from "./box"
import { SettingRow } from "./setting-row"
import { SwatchRow } from "./swatch-row"

const skies = [
  { value: "blue", label: "Blue" },
  { value: "sea", label: "Sea" },
  { value: "dawn", label: "Dawn" },
  { value: "slate", label: "Slate" },
] as const
const buttons = [
  { value: "ink", label: "Ink" },
  { value: "blue", label: "Blue" },
  { value: "green", label: "Green" },
  { value: "violet", label: "Violet" },
] as const

function Colours() {
  const [sky, setSky] = useState<Look["sky"]>("sea")
  const [button, setButton] = useState<Look["buttons"]>("ink")
  return (
    <Box>
      <SettingRow
        wide
        title="Sky"
        control={<SwatchRow label="Sky" of="sky" value={sky} onChange={setSky} options={skies} />}
      />
      <SettingRow
        wide
        title="Buttons"
        control={
          <SwatchRow
            label="Buttons"
            of="buttons"
            value={button}
            onChange={setButton}
            options={buttons}
          />
        }
      />
    </Box>
  )
}

export const swatchRow: GalleryEntry = {
  name: "swatch-row",
  states: { "The sky and the buttons": Colours },
}
