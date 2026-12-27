"use client"

import type { GalleryEntry } from "@/components/gallery/entry"
import { Button } from "@/components/ui/button"
import { ButtonPair } from "./button-pair"
import { showRefusal, showUndo, UndoToast } from "./undo-toast"

export const undoToast: GalleryEntry = {
  name: "undo-toast",
  states: {
    "Says what changed, or why not": () => (
      <>
        <ButtonPair>
          <Button
            variant="secondary"
            onClick={() => {
              showUndo({ message: "₹649 freed before payday", onUndo: () => undefined })
            }}
          >
            Show it
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              showUndo({
                message: "Films ended here. Cancel it with the provider too",
                onUndo: () => undefined,
                link: { label: "Open cancel page", href: "https://films.example" },
              })
            }}
          >
            Show one with a link
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              showRefusal({ message: "Could not save just now.", onRetry: () => undefined })
            }}
          >
            Show a refusal
          </Button>
        </ButtonPair>
        <UndoToast />
      </>
    ),
  },
}
