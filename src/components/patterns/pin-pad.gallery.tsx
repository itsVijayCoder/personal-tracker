import type { ComponentProps } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { Icon } from "./icon"
import { PinPad } from "./pin-pad"

const fingerprint = {
  face: <Icon name="fingerprint" />,
  label: "Use fingerprint",
  onPress: () => undefined,
}

const OnTheSky = (pad: Partial<ComponentProps<typeof PinPad>>) => (
  <div className="rounded-2xl bg-linear-to-b from-sky-top to-sky-bottom p-5 [--ring:var(--on-sky)]">
    <PinPad length={6} onComplete={() => undefined} {...pad} />
  </div>
)

export const pinPad: GalleryEntry = {
  name: "pin-pad",
  states: {
    "To unlock": () => <OnTheSky other={fingerprint} />,
    "To choose one": () => <OnTheSky ask="Type it again" />,
    "After a wrong one": () => (
      <OnTheSky other={fingerprint} wrong="Wrong MPIN. 4 tries left." attempt={1} />
    ),
    "No try left": () => (
      <OnTheSky other={fingerprint} wrong="MPIN is off on this phone. Use your fingerprint." off />
    ),
  },
}
