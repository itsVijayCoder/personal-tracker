import type { GalleryEntry } from "@/components/gallery/entry"
import { Icon } from "./icon"
import { KeyGrid } from "./key-grid"

const nothing = () => undefined

export const keyGrid: GalleryEntry = {
  name: "key-grid",
  states: {
    "Filled, outlined, and an empty place": () => (
      <KeyGrid
        look="keypad"
        keys={[
          { key: "1" },
          null,
          { key: "00" },
          { key: "back", face: <Icon name="backspace" />, label: "Delete last", quiet: true },
        ]}
        onKey={nothing}
        fromKeyboard={nothing}
      />
    ),
    "Not available": () => (
      <KeyGrid
        look="keypad"
        keys={[{ key: "1" }]}
        onKey={nothing}
        fromKeyboard={nothing}
        disabled
      />
    ),
  },
}
