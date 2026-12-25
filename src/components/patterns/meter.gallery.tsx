import type { GalleryEntry } from "@/components/gallery/entry"
import { Meter } from "./meter"

export const meter: GalleryEntry = {
  name: "meter",
  states: {
    "Room left": () => <Meter label="Eating out" value={1200} max={4000} />,
    "Close to the limit": () => <Meter label="Eating out" value={3700} max={4000} tone="near" />,
    Over: () => <Meter label="Eating out" value={4400} max={4000} tone="over" />,
    Empty: () => <Meter label="Eating out" value={0} max={4000} />,
  },
}
