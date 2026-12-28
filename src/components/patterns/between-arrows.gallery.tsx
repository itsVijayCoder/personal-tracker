"use client"

import type { GalleryEntry } from "@/components/gallery/entry"
import { BetweenArrows } from "./between-arrows"

const onPress = () => undefined

export const betweenArrows: GalleryEntry = {
  name: "between-arrows",
  states: {
    "Both ways": () => (
      <p className="font-medium">
        <BetweenArrows
          before={{ label: "Month before", onPress }}
          after={{ label: "Month after", onPress }}
        >
          Spent in November
        </BetweenArrows>
      </p>
    ),
    "The last one": () => (
      <p className="font-medium">
        <BetweenArrows
          before={{ label: "Month before", onPress }}
          after={{ label: "Month after", onPress: null }}
        >
          Spent this month
        </BetweenArrows>
      </p>
    ),
  },
}
