"use client"

import { Amount } from "@/components/patterns/amount"
import { ListRow, RowMark } from "@/components/patterns/list-row"
import { lineOf, type MoneyLists, type SeenEntry } from "../domain"

interface EntryRowProps {
  entry: SeenEntry
  lists: MoneyLists
  /** Its day, where the list does not say it. */
  on?: string
  /** The account the list is about, which its rows need not name. */
  here?: string
  onPress: () => void
}

const upperFirst = (text: string) => text.slice(0, 1).toUpperCase() + text.slice(1)

/** One entry in a list. */
export function EntryRow({ entry, lists, on, here, onPress }: EntryRowProps) {
  const { icon, title, about, tone } = lineOf(entry, lists)
  const [first, ...rest] = about.filter((one) => one !== here)
  return (
    <ListRow
      lead={<RowMark name={icon} />}
      title={title}
      // The day comes before the account, so that a narrow screen does not cut it off.
      note={[first, first === undefined ? on && upperFirst(on) : on, ...rest]
        .filter((one) => one !== undefined)
        .join(", ")}
      value={<Amount value={entry.amount} tone={tone} />}
      onPress={onPress}
    />
  )
}
