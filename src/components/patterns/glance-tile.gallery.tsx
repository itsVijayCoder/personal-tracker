"use client"

import type { GalleryEntry } from "@/components/gallery/entry"
import { rupees } from "@/shared/money"
import { Amount } from "./amount"
import { GlanceTile, GlanceTiles, MiniBars } from "./glance-tile"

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
      <GlanceTiles>
        <Money days={[180, 640, 480, 60, 560, 780, 260]} />
        <GlanceTile
          area="documents"
          name="Documents"
          value="12 days"
          note="until car insurance ends"
          href="/gallery"
        />
      </GlanceTiles>
    ),
    "Nothing spent, and ten digits": () => (
      <GlanceTiles>
        <Money days={[0, 0, 0, 0, 0, 0, 0]} />
        <Money days={[0, 0, -200, 0, 0, 0, 9_999_999_999]} />
      </GlanceTiles>
    ),
  },
}
