import type { ReactNode } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { Button } from "@/components/ui/button"
import { Icon } from "./icon"
import { SkyCover, SkyScreen } from "./sky-screen"

/** Holds what would fill the screen. */
const Frame = ({ children }: { children: ReactNode }) => (
  <div className="h-150 overflow-y-auto rounded-2xl contain-layout">{children}</div>
)

export const skyScreen: GalleryEntry = {
  name: "sky-screen",
  states: {
    Locked: () => (
      <Frame>
        <SkyScreen
          title="Hello again"
          note="Friday 25 December"
          horizon
          foot={
            <div className="flex flex-col items-center gap-1.5 text-center font-semibold">
              <Button size="round" aria-label="Unlock with fingerprint">
                <Icon name="fingerprint" />
              </Button>
              <Button variant="ghost">Use MPIN</Button>
            </div>
          }
        />
      </Frame>
    ),
    "The passkey is being read": () => (
      <Frame>
        <SkyScreen
          title="Welcome back"
          foot={
            <Button size="wide">
              <Icon name="fingerprint" className="animate-draw" />
              Use passkey
            </Button>
          }
        />
      </Frame>
    ),
    "Put away": () => (
      <Frame>
        <p className="p-5">Nobody can read this.</p>
        <SkyCover on />
      </Frame>
    ),
  },
}
