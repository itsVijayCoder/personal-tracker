"use client"

import type { GalleryEntry } from "@/components/gallery/entry"
import { OpenMore } from "./more-button"
import { SkyFrame } from "./sky-frame"

export const skyFrame: GalleryEntry = {
  name: "sky-frame",
  states: {
    "With More": () => (
      <OpenMore value={() => undefined}>
        <SkyFrame header={<p>The figure and its words stand here, and never reach the button.</p>}>
          <div className="mark mt-auto h-34 bg-background" />
        </SkyFrame>
      </OpenMore>
    ),
  },
}
