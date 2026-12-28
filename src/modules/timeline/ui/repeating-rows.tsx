"use client"

import { Amount } from "@/components/patterns/amount"
import { ListRow, RowDay } from "@/components/patterns/list-row"
import { ShowMore } from "@/components/patterns/show-more"
import type { DateKey } from "@/shared/date"
import { type Repeating, repeatOf, usesIn } from "../domain"
import { repeatName } from "./how-often"
import { timesText, waitsText } from "./words"

const most = 5

interface RepeatingRowsProps {
  all: readonly Repeating[]
  today: DateKey
  onOpen: (one: Repeating) => void
}

/** What goes on, the next date first. */
export function RepeatingRows({ all, today, onOpen }: RepeatingRowsProps) {
  return (
    <ShowMore items={all.map((one) => ({ id: one.item.seriesId, one }))} first={most}>
      {({ one }) => (
        <ListRow
          lead={<RowDay date={one.next.due} />}
          title={one.next.item.name}
          note={noteOf(one, today)}
          value={
            <Amount
              value={one.next.item.amount}
              tone={one.next.item.entryKind === "in" ? "in" : "plain"}
            />
          }
          onPress={() => {
            onOpen(one)
          }}
        />
      )}
    </ShowMore>
  )
}

function noteOf(one: Repeating, today: DateKey): string {
  const { item, details, next } = one
  if (next.waits) return waitsText(one)
  const repeat = repeatOf(item.rule)
  const { count } = usesIn(details.uses, today)
  const isFree = item.trialEnds !== null && item.trialEnds > today
  return [
    isFree ? "Free until then" : repeat === null ? "Once" : repeatName(repeat),
    ...(details.tracksUse && count > 0 ? [`used ${timesText(count)} this week`] : []),
    ...(item.isMainIncome ? ["main income"] : []),
  ].join(", ")
}
