"use client"

import type { GalleryEntry } from "@/components/gallery/entry"
import { rupees } from "@/shared/money"
import { Box } from "./box"
import { ListRow } from "./list-row"
import { OpenMore } from "./more-button"
import { SkyFigure } from "./sky-figure"
import { SkyHeader } from "./sky-header"
import { EmptySkyline } from "./skyline"

const views = [
  { name: "Spending", href: "/gallery" },
  { name: "Accounts", href: "/gallery/accounts" },
]
/** The room around a page, as the shell gives it. */
const page = "[--page-left:20px] [--page-right:20px] [--page-top:16px]"

export const skyHeader: GalleryEntry = {
  name: "sky-header",
  states: {
    "With a chart at its foot": () => (
      <OpenMore value={() => undefined}>
        <div className={page}>
          <SkyHeader title="Money" views={views} current="/gallery" chart={<EmptySkyline />}>
            <SkyFigure
              above="Spent this month"
              value={rupees(44_911)}
              below="30 Nov to 30 Dec"
              isFollowing
            />
          </SkyHeader>
        </div>
      </OpenMore>
    ),
    "With something that stands into it": () => (
      <div className={page}>
        <SkyHeader title="Your money" views={views} current="/gallery/accounts">
          <SkyFigure
            above="What you have"
            value={rupees(85_861)}
            below="₹2,961 owed on 2 cards"
            isFollowing
          />
        </SkyHeader>
        <div className="relative px-5">
          <Box>
            <ListRow title="Main bank" value="₹31,221" />
          </Box>
        </div>
      </div>
    ),
  },
}
