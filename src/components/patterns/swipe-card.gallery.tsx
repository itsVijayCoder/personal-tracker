"use client"

import type { GalleryEntry } from "@/components/gallery/entry"
import type { Area } from "@/shared/area"
import { SwipeCard } from "./swipe-card"

const Card = ({ area, title }: { area: Area; title: string }) => (
  <SwipeCard
    question={{
      ...{ key: area, area, title, text: "It goes back to its place, as a sheet asks for more." },
      yes: { label: "White, to the right", asks: true },
      no: { label: "Dark, to the left", asks: true },
    }}
    rest="Last one"
    at={0}
    onAnswer={() => undefined}
  />
)

export const swipeCard: GalleryEntry = {
  name: "swipe-card",
  states: {
    Money: () => <Card area="money" title="Everyday card bill is ready" />,
    Health: () => <Card area="health" title="Time for your weekly weigh-in" />,
    Ideas: () => <Card area="ideas" title="Pocket weather station is due a second look" />,
    Documents: () => <Card area="documents" title="Car insurance ends in 12 days" />,
  },
}
