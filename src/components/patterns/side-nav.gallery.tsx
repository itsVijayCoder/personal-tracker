import type { GalleryEntry } from "@/components/gallery/entry"
import { samplePlaces } from "@/components/gallery/places"
import { SideNav } from "./side-nav"

export const sideNav: GalleryEntry = {
  name: "side-nav",
  states: {
    "At a place": () => (
      <div className="h-105 w-[9.5rem]">
        <SideNav
          places={samplePlaces}
          path="/health"
          onAdd={() => undefined}
          onLock={() => undefined}
        />
      </div>
    ),
  },
}
