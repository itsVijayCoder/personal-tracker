"use client"

import type { GalleryEntry } from "@/components/gallery/entry"
import { MoreButton, OpenMore } from "./more-button"

export const moreButton: GalleryEntry = {
  name: "more-button",
  states: {
    "On a page": () => (
      <OpenMore value={() => undefined}>
        <MoreButton />
      </OpenMore>
    ),
    "In the sky": () => (
      <OpenMore value={() => undefined}>
        <div className="mark sky p-4">
          <MoreButton variant="glass" />
        </div>
      </OpenMore>
    ),
  },
}
