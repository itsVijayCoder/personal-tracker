"use client"

import type { GalleryEntry } from "@/components/gallery/entry"
import { Button } from "@/components/ui/button"
import { showUndo, UndoToast } from "./undo-toast"

export const undoToast: GalleryEntry = {
  name: "undo-toast",
  states: {
    "Says what changed": () => (
      <>
        <Button
          variant="secondary"
          onClick={() => {
            showUndo({ message: "₹649 freed before payday", onUndo: () => undefined })
          }}
        >
          Show it
        </Button>
        <UndoToast />
      </>
    ),
  },
}
