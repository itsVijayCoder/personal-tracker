"use client"

import { ButtonPair } from "@/components/patterns/button-pair"
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet"
import type { Sheet } from "@/components/patterns/use-sheet"
import { Button } from "@/components/ui/button"
import type { BillAnswer } from "@/modules/money/domain"

interface LetGo {
  name: string
  isIncome: boolean
  go: (bill: BillAnswer) => void
}

/** Asks what becomes of a bill whose entry is deleted, or becomes something else. */
export function LetGoSheet({ sheet }: { sheet: Sheet<LetGo> }) {
  const { open, onOpenChange, about } = sheet
  const choice = (bill: BillAnswer, label: string) => (
    <Button
      variant="secondary"
      onClick={() => {
        onOpenChange(false)
        about?.go(bill)
      }}
    >
      {label}
    </Button>
  )
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title={`What about ${about?.name ?? "it"}?`}
      description="This entry had settled it."
    >
      <ButtonPair>
        {choice("reopened", `It has not ${about?.isIncome === true ? "come" : "gone out"} yet`)}
        {choice("skipped", "Skip this one")}
      </ButtonPair>
    </ResponsiveSheet>
  )
}
