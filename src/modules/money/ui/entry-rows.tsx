"use client"

import { openEntryToChange } from "@/client/stores/entry"
import { RowShapes } from "@/components/patterns/rows-loading"
import { ShowMore } from "@/components/patterns/show-more"
import { TryAgain } from "@/components/patterns/try-again"
import { innerDayText } from "@/components/text/day"
import type { MoneyLists } from "../domain"
import { EntryRow } from "./entry-row"
import { useEntries } from "./use-entries"

interface EntryRowsProps {
  /** Which ones. All of them are of one day, or each says its own. */
  of: Parameters<typeof useEntries>[0]
  lists: MoneyLists
  /** Not while a finger is still on its way to another. What is there already is shown. */
  isWanted?: boolean
  /** How many are in sight at first. All of them unless told otherwise. */
  first?: number
  /** How many there are, where somebody counted them. */
  total?: number | undefined
  /** The account they are all of, which no row names then. */
  here?: string
  empty: string
}

/** Some of the entries, in a box. Older ones open in place. */
export function EntryRows({
  of,
  lists,
  isWanted = true,
  first = Infinity,
  total,
  here,
  empty,
}: EntryRowsProps) {
  const answer = useEntries(of, isWanted)
  if (answer.is === "loading") return <RowShapes />
  if (answer.is === "failed") return <TryAgain why={answer.why} onRetry={answer.retry} />
  const { entries, isToTheEnd, older, today } = answer
  if (entries.length === 0) return <p className="py-3 text-muted-foreground">{empty}</p>
  return (
    <ShowMore
      items={entries}
      first={first}
      {...(!isToTheEnd && {
        ...(total !== undefined && { total }),
        older: {
          ...older,
          label: of.on === undefined ? "Show older entries" : "Show the rest of this day",
        },
      })}
    >
      {(entry) => (
        <EntryRow
          {...{ entry, lists }}
          {...(here !== undefined && { here })}
          {...(of.on === undefined && { on: innerDayText(entry.date, today) })}
          onPress={() => {
            openEntryToChange(entry)
          }}
        />
      )}
    </ShowMore>
  )
}
