"use client"

import { Amount } from "@/components/patterns/amount"
import { ListRow, RowDay } from "@/components/patterns/list-row"
import { ShowMore } from "@/components/patterns/show-more"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { type Repeating, repeatOf, usesIn } from "../domain"
import { repeatName } from "./how-often"
import { timesText, usedLately, waitsText } from "./words"

const most = 5

export interface RepeatingRowsProps {
  all: readonly Repeating[]
  today: DateKey
  onOpen: (one: Repeating) => void
  /** How many are in sight at first. */
  first?: number
}

/** What goes on, the next date first. */
export function RepeatingRows({ all, today, onOpen, first = most }: RepeatingRowsProps) {
  const write = useWriteAmount()
  return (
    <ShowMore items={all.map((one) => ({ id: one.item.seriesId, one }))} first={first}>
      {({ one }) => (
        <ListRow
          lead={<RowDay date={one.next.due} />}
          title={one.next.item.name}
          note={noteOf(one, today, write)}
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

function noteOf(one: Repeating, today: DateKey, write: (amount: Paise) => string): string {
  const { item, next } = one
  if (next.waits) return waitsText(one)
  const repeat = repeatOf(item.rule)
  const isFree = item.trialEnds !== null && item.trialEnds > today
  return [
    isFree ? "Free until then" : repeat === null ? "Once" : repeatName(repeat),
    ...ofItsUse(one, today, write),
    ...(item.isMainIncome ? ["main income"] : []),
  ].join(", ")
}

/** What is said of its use: of the last four weeks as soon as enough of them are known. */
function ofItsUse(one: Repeating, today: DateKey, write: (amount: Paise) => string): string[] {
  const lately = usedLately(one, today, write)
  if (lately === null) {
    const { count } = usesIn(one.details.uses, today)
    return one.details.tracksUse && count > 0 ? [`used ${timesText(count)} this week`] : []
  }
  const { times, cost } = lately
  const used = times === 0 ? "not used" : `used ${timesText(times)}`
  return [`${used} in the last 4 weeks`, ...(cost === null ? [] : [cost])]
}
