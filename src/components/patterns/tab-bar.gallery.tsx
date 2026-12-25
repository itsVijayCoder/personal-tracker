import type { GalleryEntry } from "@/components/gallery/entry"
import { samplePlaces } from "@/components/gallery/places"
import { TabBar } from "./tab-bar"

const At = ({ path }: { path: string }) => (
  <TabBar places={samplePlaces.bar} path={path} onAdd={() => undefined} />
)

export const tabBar: GalleryEntry = {
  name: "tab-bar",
  states: {
    "At the first place": () => <At path="/" />,
    "Inside a place beside Add": () => <At path="/health/weight" />,
    "At a place that it does not show": () => <At path="/documents" />,
  },
}
