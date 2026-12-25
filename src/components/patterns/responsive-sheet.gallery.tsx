"use client"

import { type ReactNode, useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { Button } from "@/components/ui/button"
import { ButtonPair } from "./button-pair"
import { ListRow, RowIcon } from "./list-row"
import { ResponsiveSheet } from "./responsive-sheet"

function Opens({
  title,
  description,
  size = "content",
  children,
}: {
  title: string
  description?: string
  size?: "content" | "full"
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          setOpen(true)
        }}
      >
        Open {title}
      </Button>
      <ResponsiveSheet
        open={open}
        onOpenChange={setOpen}
        title={title}
        size={size}
        {...(description !== undefined && { description })}
      >
        {children}
      </ResponsiveSheet>
    </>
  )
}

export const responsiveSheet: GalleryEntry = {
  name: "responsive-sheet",
  states: {
    "As high as what is in it": () => (
      <Opens title="Places">
        <div className="divide-y divide-border">
          <ListRow lead={<RowIcon name="documents" />} title="Documents" note="4 expiry dates" />
          <ListRow lead={<RowIcon name="settings" />} title="Settings" note="Look, home, money" />
        </div>
      </Opens>
    ),
    "With a sheet on top": () => (
      <Opens title="Gym" description="₹1,500 on Tuesday">
        <ButtonPair>
          <Button variant="secondary">Keep it</Button>
          <Opens title="Cancel">
            <Button size="wide">Cancel it</Button>
          </Opens>
        </ButtonPair>
      </Opens>
    ),
    "As high as the screen": () => (
      <Opens title="Add" size="full" description="What would you like to add?">
        <p>The rest of the screen.</p>
      </Opens>
    ),
  },
}
