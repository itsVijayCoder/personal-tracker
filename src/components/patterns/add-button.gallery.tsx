"use client"

import type { GalleryEntry } from "@/components/gallery/entry"
import { AddButton } from "./add-button"

export const addButton: GalleryEntry = {
  name: "add-button",
  states: {
    "On a part of a page": () => <AddButton label="New goal" onPress={() => undefined} />,
  },
}
