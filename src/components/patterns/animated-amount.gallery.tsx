"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { Button } from "@/components/ui/button"
import { rupees } from "@/shared/money"
import { AnimatedAmount } from "./animated-amount"

function Changes() {
  const [value, setValue] = useState(rupees(7433))
  return (
    <div className="grid justify-items-start gap-3">
      <AnimatedAmount value={value} />
      <Button
        variant="secondary"
        onClick={() => {
          setValue(rupees(value === rupees(7433) ? 8082 : 7433))
        }}
      >
        Change it
      </Button>
    </div>
  )
}

export const animatedAmount: GalleryEntry = {
  name: "animated-amount",
  states: { "Counts to a new value": Changes },
}
