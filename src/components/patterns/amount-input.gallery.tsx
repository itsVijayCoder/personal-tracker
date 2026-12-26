"use client"

import { useState } from "react"
import type { GalleryEntry } from "@/components/gallery/entry"
import { rupees } from "@/shared/money"
import { AmountInput } from "./amount-input"
import { FormField } from "./form-field"

function Limit({ stored }: { stored: number | null }) {
  const [typed, setTyped] = useState<string>()
  return (
    <FormField label="Limit">
      <AmountInput typed={typed} stored={stored} onType={setTyped} />
    </FormField>
  )
}

export const amountInput: GalleryEntry = {
  name: "amount-input",
  states: {
    Empty: () => <Limit stored={null} />,
    "With what is stored": () => <Limit stored={rupees(100_000)} />,
  },
}
