"use client"

import { openEntryToChange } from "@/client/stores/entry"
import { clearSearch } from "@/client/stores/entry-search"
import { Box } from "@/components/patterns/box"
import { RowShapes } from "@/components/patterns/rows-loading"
import { Section } from "@/components/patterns/section"
import { SectionLink } from "@/components/patterns/section-link"
import { TryAgain } from "@/components/patterns/try-again"
import { shortDayText } from "@/components/text/day"
import type { ListedAccount, MoneyLists } from "../domain"
import { EntryRow } from "./entry-row"
import { useEntries } from "./use-entries"

interface LatestHereProps {
  account: ListedAccount
  lists: MoneyLists
}

/** The last things that happened in an account. */
export function LatestHere({ account, lists }: LatestHereProps) {
  const { id, name } = account
  return (
    <Section
      title="Latest here"
      action={
        <SectionLink
          href={`/money/entries?show=${id}`}
          label={`All entries of ${name}`}
          onPress={clearSearch}
        >
          All
        </SectionLink>
      }
    >
      <Box>
        <Rows {...{ account, lists }} />
      </Box>
    </Section>
  )
}

function Rows({ account: { id, name }, lists }: LatestHereProps) {
  const answer = useEntries({ show: id })
  if (answer.is === "loading") return <RowShapes />
  if (answer.is === "failed") return <TryAgain why={answer.why} onRetry={answer.retry} />
  const { entries, today } = answer
  if (entries.length === 0) return <p className="py-3 text-muted-foreground">No entries yet.</p>
  return entries.slice(0, 4).map((entry) => (
    <EntryRow
      key={entry.id}
      {...{ entry, lists }}
      here={name}
      on={shortDayText(entry.date, today).replace(/^[TY]/, (letter) => letter.toLowerCase())}
      onPress={() => {
        openEntryToChange(entry)
      }}
    />
  ))
}
