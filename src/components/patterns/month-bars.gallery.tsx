"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { rupees } from "@/shared/money"
import { Box } from "./box"
import { MonthBars } from "./month-bars"

const names = ["July", "August", "September", "October", "November", "December"]

function Example({ values }: { values: readonly (number | null)[] }) {
  const [value, setValue] = useState("December")
  return (
    <Box>
      <MonthBars
        title="An example"
        months={values.map((amount, at) => {
          const name = names[at] ?? ""
          return {
            ...{ key: name, name, label: name.slice(0, 3) },
            value: amount === null ? null : rupees(amount),
          }
        })}
        value={value}
        onChange={setValue}
      />
    </Box>
  )
}

export const monthBars: GalleryEntry = {
  name: "month-bars",
  states: {
    "Six months": () => <Example values={[6_100, 7_450, 5_200, 8_900, 6_640, 4_490]} />,
    "Known for two of them": () => <Example values={[null, null, null, null, 6_640, 120]} />,
    "Nothing yet": () => <Example values={[null, null, null, null, null, 0]} />,
  },
}
