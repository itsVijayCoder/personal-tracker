"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { samplePlaces } from "@/components/gallery/places"
import { Button } from "@/components/ui/button"
import { setPreferences } from "@/components/preferences/preferences"
import { MoreMenu } from "./more-menu"

function Opens() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          setOpen(true)
        }}
      >
        Open the menu
      </Button>
      <MoreMenu
        places={samplePlaces.more}
        open={open}
        onOpenChange={setOpen}
        onLock={() => undefined}
        onHide={(hidden) => {
          setPreferences({ hidden })
        }}
      />
    </>
  )
}

export const moreMenu: GalleryEntry = {
  name: "more-menu",
  states: { "With two places": Opens },
}
