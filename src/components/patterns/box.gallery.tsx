import type { GalleryEntry } from "@/components/gallery/entry"
import { Box } from "./box"
import { ListRow } from "./list-row"

export const box: GalleryEntry = {
  name: "box",
  states: {
    "Rows with lines between them": () => (
      <Box>
        <ListRow title="Car insurance" note="6 January 2027" value="12 days" />
        <ListRow title="Driving licence" note="20 January 2027" value="26 days" />
      </Box>
    ),
    "One thing": () => (
      <Box>
        <p className="py-3.5">Healthy for your height is 55 to 74 kg.</p>
      </Box>
    ),
  },
}
