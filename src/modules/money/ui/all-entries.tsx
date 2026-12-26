"use client"

import { useSearchParams } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { openEntryToChange } from "@/client/stores/entry"
import { useEntrySearch } from "@/client/stores/entry-search"
import { Box } from "@/components/patterns/box"
import { ChipRow } from "@/components/patterns/chip-row"
import { RowsLoading } from "@/components/patterns/rows-loading"
import { SearchField } from "@/components/patterns/search-field"
import { Section } from "@/components/patterns/section"
import { TryAgain } from "@/components/patterns/try-again"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import { dayText } from "@/components/text/day"
import { Button } from "@/components/ui/button"
import { daysOf, type EntryDay, type MoneyLists } from "../domain"
import { EntryRow } from "./entry-row"
import { useEntries } from "./use-entries"
import { WithLists } from "./with-lists"

/** Every entry, by day, with what is searched and one filter. */
export function AllEntries() {
  return <WithLists>{(lists) => <Entries lists={lists} />}</WithLists>
}

const kinds = [
  { id: "all", name: "All" },
  { id: "out", name: "Expenses" },
  { id: "in", name: "Income" },
  { id: "move", name: "Transfers" },
]

/** The filter is in the address, so that Back and a reload keep it. It is an id, and says nothing. */
function showOnly(id: string) {
  const { pathname } = window.location
  window.history.replaceState(null, "", id === "all" ? pathname : `${pathname}?show=${id}`)
}

/** What was typed, once nobody has typed for a moment. */
function useSettled(typed: string): string {
  const [settled, setSettled] = useState(typed)
  useEffect(() => {
    const later = setTimeout(() => {
      setSettled(typed)
    }, 250)
    return () => {
      clearTimeout(later)
    }
  }, [typed])
  // Everything is there at once when the field is emptied.
  return typed === "" ? "" : settled
}

function Entries({ lists }: { lists: MoneyLists }) {
  const { typed } = useEntrySearch()
  const { hidden } = usePreferences()
  const search = useSettled(typed.trim())
  const filters = [...kinds, ...lists.accounts.map(({ id, name }) => ({ id, name }))]
  const wanted = useSearchParams().get("show")
  // An account that is gone shows everything, as its button is gone too.
  const show = filters.find(({ id }) => id === wanted)?.id ?? "all"
  return (
    <>
      <SearchField
        label="Search entries"
        placeholder={hidden ? "Shop or category" : "Shop, category or amount"}
        value={typed}
        onChange={(text) => {
          useEntrySearch.setState({ typed: text })
        }}
      />
      <div className="mt-2.5">
        <ChipRow label="Show" chips={filters} value={show} onPress={showOnly} />
      </div>
      <Days {...{ search, show, lists }} />
    </>
  )
}

interface DaysProps {
  search: string
  show: string
  lists: MoneyLists
}

function Days({ search, show, lists }: DaysProps) {
  const { hidden } = usePreferences()
  const write = useWriteAmount()
  const list = useRef<HTMLDivElement>(null)
  const answer = useEntries({ search, show, amounts: hidden ? "hidden" : "shown" })
  const rows = () => list.current?.querySelectorAll<HTMLElement>("li > button") ?? []
  /** Where older entries will start, while they are on their way. */
  const goesOnAt = useRef<number | null>(null)
  const count = answer.is === "there" ? answer.entries.length : 0
  useEffect(() => {
    // Whoever uses the keys goes on where the new ones start.
    if (goesOnAt.current !== null) rows()[goesOnAt.current]?.focus({ preventScroll: true })
    goesOnAt.current = null
  }, [count])
  if (answer.is === "loading") {
    return (
      <div className="mt-6">
        <RowsLoading />
      </div>
    )
  }
  if (answer.is === "failed") {
    return (
      <div className="mt-6">
        <Box>
          <TryAgain why={answer.why} onRetry={answer.retry} />
        </Box>
      </div>
    )
  }

  const { today, entries, found, isToTheEnd, older } = answer
  const showOlder = () => {
    if (older.isLoading) return
    goesOnAt.current = count
    older.load()
  }
  return (
    <div ref={list}>
      <p role="status" className="mt-3.5 text-muted-foreground empty:hidden">
        {entries.length === 0
          ? search === "" && show === "all"
            ? "No entries yet. Add the first one with +."
            : `Nothing matches. Try ${hidden ? "a shop or a category" : "a shop, a category or an amount"}.`
          : found && foundText(found, hidden ? null : write)}
      </p>
      {daysOf(entries, isToTheEnd).map((day) => (
        <Day key={day.date} {...{ day, today, lists }} />
      ))}
      {!isToTheEnd && (
        <div className="mt-6">
          {older.why !== null && (
            <p role="alert" className="mb-2">
              {older.why}
            </p>
          )}
          <Button variant="secondary" size="wide" aria-busy={older.isLoading} onClick={showOlder}>
            {older.why === null ? "Show older entries" : "Try again"}
          </Button>
        </div>
      )}
    </div>
  )
}

type Write = (amount: number) => string

/** What a search came to. Without `write`, no amount is given away. */
function foundText({ entries, spent }: { entries: number; spent: number }, write: Write | null) {
  const count = entries === 1 ? "1 entry" : `${entries.toLocaleString("en-IN")} entries`
  return write === null || spent === 0 ? count : `${count}, ${spentText(spent, write)}`
}

/** More can come back on a day than was spent on it. */
const spentText = (spent: number, write: Write) =>
  spent > 0 ? `${write(spent)} spent` : `${write(-spent)} back`

function sumText({ cameIn, spent }: NonNullable<EntryDay["sums"]>, write: Write) {
  const parts = [
    ...(cameIn > 0 ? [`+${write(cameIn)}`] : []),
    ...(spent === 0 ? [] : [spentText(spent, write)]),
  ]
  return parts.length === 0 ? undefined : parts.join(", ")
}

interface DayProps {
  day: EntryDay
  today: EntryDay["date"]
  lists: MoneyLists
}

function Day({ day: { date, entries, sums }, today, lists }: DayProps) {
  const { hidden } = usePreferences()
  const write = useWriteAmount()
  return (
    <Section
      title={dayText(date, today)}
      action={sums === null || hidden ? undefined : sumText(sums, write)}
    >
      <Box>
        <ul className="divide-y divide-border">
          {entries.map((entry) => (
            <li key={entry.id}>
              <EntryRow
                entry={entry}
                lists={lists}
                onPress={() => {
                  openEntryToChange(entry)
                }}
              />
            </li>
          ))}
        </ul>
      </Box>
    </Section>
  )
}
