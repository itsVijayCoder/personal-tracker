import type { GalleryEntry } from "@/components/gallery/entry"
import { PinPad } from "./pin-pad"

function OnTheSky({ tries }: { tries?: number }) {
  return (
    <div className="rounded-2xl bg-linear-to-b from-sky-top to-sky-bottom p-5">
      <PinPad length={6} onComplete={() => undefined} {...(tries !== undefined && { tries })} />
    </div>
  )
}

export const pinPad: GalleryEntry = {
  name: "pin-pad",
  states: {
    "At rest": () => <OnTheSky />,
    "After a wrong one": () => <OnTheSky tries={4} />,
    "No try left": () => <OnTheSky tries={0} />,
  },
}
