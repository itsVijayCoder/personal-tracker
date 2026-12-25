import type { GalleryEntry } from "@/components/gallery/entry"
import { AreaDot } from "./area-dot"

export const areaDot: GalleryEntry = {
  name: "area-dot",
  states: {
    "Money, health, ideas, documents": () => (
      <div className="flex gap-3">
        <AreaDot area="money" />
        <AreaDot area="health" />
        <AreaDot area="ideas" />
        <AreaDot area="documents" />
      </div>
    ),
  },
}
