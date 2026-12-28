import type { GalleryEntry } from "@/components/gallery/entry"
import { samplePlaces } from "@/components/gallery/places"
import { AppShell } from "./app-shell"
import { Box } from "./box"
import { PageHeader } from "./page-header"

export const appShell: GalleryEntry = {
  name: "app-shell",
  states: {
    "Around a page": () => (
      // Holds what would stand at the edges of the screen.
      <div className="h-150 overflow-y-auto rounded-2xl border border-border contain-layout">
        <AppShell
          places={samplePlaces}
          onAdd={() => undefined}
          onLock={() => undefined}
          onHide={() => undefined}
        >
          <PageHeader title="Health" />
          <Box>
            <p className="h-180 py-3">A page that is longer than the screen.</p>
          </Box>
        </AppShell>
      </div>
    ),
  },
}
