"use client"

import type { ComponentProps } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { OpenMore } from "./more-button"
import { PageHeader } from "./page-header"

const WithMore = (props: ComponentProps<typeof PageHeader>) => (
  <OpenMore value={() => undefined}>
    <PageHeader {...props} />
  </OpenMore>
)

export const pageHeader: GalleryEntry = {
  name: "page-header",
  states: {
    "A place": () => <WithMore title="Health" />,
    "A place that the bar does not show": () => <WithMore title="Documents" back="/" />,
    "Something with an icon": () => (
      <WithMore title="Everyday card" icon="card" back="/money/accounts" isInside />
    ),
    "A long title": () => <WithMore title="Subscriptions and memberships" back="/" />,
  },
}
