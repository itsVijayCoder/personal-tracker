import type { GalleryEntry } from "@/components/gallery/entry"
import { Box } from "./box"
import { TryAgain } from "./try-again"

export const tryAgain: GalleryEntry = {
  name: "try-again",
  states: {
    "In a box": () => (
      <Box>
        <TryAgain
          why="The app cannot be reached. Check the connection and try again."
          onRetry={() => undefined}
        />
      </Box>
    ),
  },
}
