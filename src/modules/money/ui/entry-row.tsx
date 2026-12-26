"use client"

import { Amount } from "@/components/patterns/amount"
import { ListRow, RowMark } from "@/components/patterns/list-row"
import { lineOf, type MoneyLists, type SeenEntry } from "../domain"

interface EntryRowProps {
  entry: SeenEntry
  lists: MoneyLists
  onPress: () => void
}

/** One entry in a list. */
export function EntryRow({ entry, lists, onPress }: EntryRowProps) {
  const { icon, title, about, tone } = lineOf(entry, lists)
  return (
    <ListRow
      lead={<RowMark name={icon} />}
      title={title}
      note={about.join(", ")}
      value={<Amount value={entry.amount} tone={tone} />}
      onPress={onPress}
    />
  )
}
