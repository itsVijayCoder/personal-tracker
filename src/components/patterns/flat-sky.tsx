import type { ReactNode } from "react"
import { SkyFrame } from "./sky-frame"

/**
 * The sky of Home before its figure is known. It is clear, as a warm one would say something about
 * the month, and its line is flat, so that the real one rises out of it.
 */
export function FlatSky({ children }: { children: ReactNode }) {
  return (
    <SkyFrame header={children}>
      <div
        aria-hidden
        data-slot="flat-line"
        className="mark mt-auto h-34 border-t-[2.5px] border-on-sky bg-background"
      />
    </SkyFrame>
  )
}
