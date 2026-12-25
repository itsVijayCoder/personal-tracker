import type { ComponentType } from "react"

/** What the gallery shows of one pattern. Named after its file, with a name for each state. */
export interface GalleryEntry {
  name: string
  states: Record<string, ComponentType>
}
