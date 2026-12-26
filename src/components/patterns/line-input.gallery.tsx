import type { GalleryEntry } from "@/components/gallery/entry"
import { LineInput } from "./line-input"

export const lineInput: GalleryEntry = {
  name: "line-input",
  states: {
    "Nothing in it": () => <LineInput icon="edit" label="Note" placeholder="Add a note" />,
  },
}
