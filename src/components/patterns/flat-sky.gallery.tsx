import type { GalleryEntry } from "@/components/gallery/entry"
import { FlatSky } from "./flat-sky"
import { SkyFigure } from "./sky-figure"

export const flatSky: GalleryEntry = {
  name: "flat-sky",
  states: {
    "On its way": () => (
      <FlatSky>
        <SkyFigure above="Safe to spend" value={null} />
      </FlatSky>
    ),
    "Nobody knows": () => (
      <FlatSky>
        <SkyFigure above="Safe to spend" below="Not known yet" />
      </FlatSky>
    ),
  },
}
