"use client"

import type { GalleryEntry } from "@/components/gallery/entry"
import { rupees } from "@/shared/money"
import { Amount } from "./amount"
import { GlanceTile, MiniBars } from "./glance-tile"

const Money = ({ days }: { days: readonly number[] }) => (
  <GlanceTile
    area="money"
    name="Money"
    chart={<MiniBars values={days} />}
    value={<Amount value={rupees(Math.abs(days.at(-1) ?? 0))} size="tile" />}
    note="spent today"
    href="/gallery"
  />
)

export const glanceTile: GalleryEntry = {
  name: "glance-tile",
  states: {
    "Side by side": () => (
      <div className="grid grid-cols-2 gap-2.5">
        <Money days={[180, 640, 480, 60, 560, 780, 260]} />
        <GlanceTile
          area="documents"
          name="Documents"
          value="12 days"
          note="until car insurance ends"
          href="/gallery"
        />
      </div>
    ),
    "Nothing spent, and ten digits": () => (
      <div className="grid grid-cols-2 gap-2.5">
        <Money days={[0, 0, 0, 0, 0, 0, 0]} />
        <Money days={[0, 0, -200, 0, 0, 0, 9_999_999_999]} />
      </div>
    ),
  },
}
