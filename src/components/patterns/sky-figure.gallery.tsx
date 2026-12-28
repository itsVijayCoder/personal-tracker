"use client"

import type { ReactNode } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { rupees } from "@/shared/money"
import { SkyFigure } from "./sky-figure"

const InTheSky = ({ children }: { children: ReactNode }) => (
  <div className="mark sky p-5 text-on-sky">{children}</div>
)

export const skyFigure: GalleryEntry = {
  name: "sky-figure",
  states: {
    "At rest": () => (
      <InTheSky>
        <SkyFigure
          above="Safe to spend"
          ask={{ label: "How?", onPress: () => undefined }}
          value={rupees(7433)}
          below="until payday, about ₹1,238 a day"
        />
      </InTheSky>
    ),
    "Of a day": () => (
      <InTheSky>
        <SkyFigure above="Thursday 31 Dec" value={rupees(105_394)} below="Payday" isFollowing />
      </InTheSky>
    ),
    "Below a title": () => <SkyFigure value={rupees(31_221)} below="Counted in safe to spend." />,
    "Ten digits": () => (
      <InTheSky>
        <SkyFigure
          above="Wednesday 30 Dec"
          value={rupees(-9_999_999_999)}
          below="balance that day, 1 day to payday"
          isFollowing
        />
      </InTheSky>
    ),
  },
}
