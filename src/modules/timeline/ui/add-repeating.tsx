"use client"

import { useAnswer } from "@/client/use-answer"
import { Box } from "@/components/patterns/box"
import { ListRow, RowIcon } from "@/components/patterns/list-row"
import { RowsLoading } from "@/components/patterns/rows-loading"
import { TryAgain } from "@/components/patterns/try-again"
import { useSheet } from "@/components/patterns/use-sheet"
import { repeatingIn, timelineContracts } from "../domain"
import type { NewKind } from "./item-draft"
import type { ItemAbout } from "./item-sheet"
import { ItemSheet } from "./later"
import { RepeatingRows } from "./repeating-rows"

interface AddRepeatingProps {
  kind: NewKind
  /** On the row that adds the first one, and on the one that adds more. */
  label: string
  more?: string
  note?: string
}

/** What there is of one kind, and one more. For the first run, which has no room for anything else. */
export function AddRepeating({ kind, label, more, note }: AddRepeatingProps) {
  const figures = useAnswer(timelineContracts.moneySnapshot, {})
  const sheet = useSheet<ItemAbout>()
  if (figures.is === "loading") return <RowsLoading />
  if (figures.is === "failed") {
    return (
      <Box>
        <TryAgain why={figures.why} onRetry={figures.retry} />
      </Box>
    )
  }
  const { today } = figures.data
  const all = repeatingIn(figures.data).filter(({ item }) => item.label === kind)
  const isMore = more !== undefined && all.length > 0
  return (
    <>
      <Box>
        {all.length > 0 && <RepeatingRows all={all} today={today} onOpen={sheet.show} />}
        <ListRow
          lead={<RowIcon name="plus" />}
          title={isMore ? more : label}
          {...(note !== undefined && !isMore && { note })}
          onPress={() => {
            sheet.show(kind)
          }}
        />
      </Box>
      <ItemSheet sheet={sheet} />
    </>
  )
}
