import type { GalleryEntry } from "@/components/gallery/entry"
import { CodeList } from "./code-list"

export const codeList: GalleryEntry = {
  name: "code-list",
  states: {
    "Made-up codes": () => (
      <CodeList codes={["TEST AAAA TEST AAAA", "TEST BBBB TEST BBBB", "TEST CCCC TEST CCCC"]} />
    ),
  },
}
