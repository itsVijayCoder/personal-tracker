"use client"

import { Amount } from "@/components/patterns/amount"
import { ListRow } from "@/components/patterns/list-row"
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { Button } from "@/components/ui/button"
import { type MoneySnapshot, safeToSpend } from "../domain"
import { howInWords } from "./how-words"

interface HowSheetProps {
  snapshot: MoneySnapshot
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** The sum behind safe to spend. */
export function HowSheet({ snapshot, open, onOpenChange }: HowSheetProps) {
  const write = useWriteAmount()
  const safe = safeToSpend(snapshot)
  const { about, rows, note } = howInWords({ snapshot, safe, write })
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title="How this is worked out"
      description={about}
    >
      <div className="divide-y divide-border">
        {rows.map(({ id, title, note, amount }) => (
          <ListRow
            key={id}
            isSlim
            title={title}
            {...(note !== undefined && { note })}
            value={<Amount value={amount} />}
          />
        ))}
        <ListRow
          isSlim
          title={<strong className="font-bold">Safe to spend</strong>}
          value={<Amount value={safe.amount} />}
        />
      </div>
      {note !== undefined && <p className="mt-3 text-muted-foreground">{note}</p>}
      <Button
        size="wide"
        className="mt-4.5"
        onClick={() => {
          onOpenChange(false)
        }}
      >
        Got it
      </Button>
    </ResponsiveSheet>
  )
}
