"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { rupees } from "@/shared/money"
import { PairedBars } from "./paired-bars"

const months = [
  ["Jul", "July"],
  ["Aug", "August"],
  ["Sep", "September"],
  ["Oct", "October"],
  ["Nov", "November"],
  ["Dec", "December"],
] as const

function Example({ values }: { values: readonly (readonly [number, number] | null)[] }) {
  const [key, setKey] = useState("Dec")
  return (
    <div className="mark bg-linear-to-b from-sky-top to-sky-bottom to-88%">
      <PairedBars
        title="An example"
        names={["Came in", "Went out"]}
        pairs={months.map(([label, name], at) => {
          const pair = values[at] ?? null
          return { key: label, label, name, values: pair && [rupees(pair[0]), rupees(pair[1])] }
        })}
        value={key}
        onChange={setKey}
      />
    </div>
  )
}

export const pairedBars: GalleryEntry = {
  name: "paired-bars",
  states: {
    "Six months": () => (
      <Example
        values={[
          [80_000, 61_200],
          [80_000, 74_900],
          [86_500, 58_300],
          [80_000, 83_100],
          [80_000, 66_400],
          [80_000, 44_911],
        ]}
      />
    ),
    "Known for two of them": () => (
      <Example values={[null, null, null, null, [80_000, 300], [0, 44_911]]} />
    ),
    "Nothing yet": () => <Example values={[]} />,
  },
}
