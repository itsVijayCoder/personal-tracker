"use client"

import type { ReactNode } from "react"
import { openEntryToChange } from "@/client/stores/entry"
import { clearSearch } from "@/client/stores/entry-search"
import { useAnswerOfToday } from "@/client/use-answer"
import { Amount } from "@/components/patterns/amount"
import { Box } from "@/components/patterns/box"
import { ListRow, RowMark } from "@/components/patterns/list-row"
import { Meter } from "@/components/patterns/meter"
import { RowShapes } from "@/components/patterns/rows-loading"
import { Section } from "@/components/patterns/section"
import { SectionLink } from "@/components/patterns/section-link"
import { ShowMore } from "@/components/patterns/show-more"
import { SplitBar } from "@/components/patterns/split-bar"
import { TryAgain } from "@/components/patterns/try-again"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { monthText, plainDayText, wholeDayText } from "@/components/text/day"
import { Button } from "@/components/ui/button"
import { isKnown, safeToSpend, timelineContracts } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import {
  againstLastMonth,
  howPaid,
  type ListedAccount,
  mayBeUsual,
  type MonthDay,
  type MonthView,
  type MoneyLists,
} from "../domain"
import { Balance } from "./balance"
import { EntryRow } from "./entry-row"
import { RepeatingLink } from "./repeating-link"
import { useEntries } from "./use-entries"
import { useSettled } from "./use-settled"
import { WithLists } from "./with-lists"

interface SpendingListsProps {
  view: MonthView
  chosen: MonthDay | undefined
  /** Back from a day to all of them. */
  onWhole: () => void
}

/** Below the skyline: what a day holds, and what the month is made of. */
export function SpendingLists({ view, chosen, onWhole }: SpendingListsProps) {
  const isNow = view.after === null
  return (
    // The first part of a page has its own room above. A list on its way has none.
    <div className="*:first:mt-4.5">
      <WithLists>
        {(lists) => (
          <>
            {chosen !== undefined ? (
              <OneDay {...{ lists, onWhole }} date={chosen.date} />
            ) : isNow ? (
              <Today {...{ view, lists }} />
            ) : (
              <Biggest {...{ view, lists }} />
            )}
            <div className="mt-3.5">
              <RepeatingLink />
            </div>
            <div className="wide:grid wide:grid-cols-2 wide:gap-x-8.5">
              <div className="min-w-0">
                <WhereItWent {...{ view, lists }} />
              </div>
              <div className="min-w-0">
                <HowPaid {...{ view, lists }} />
                <AgainstLast {...{ view, lists }} />
              </div>
            </div>
          </>
        )}
      </WithLists>
    </div>
  )
}

interface PartProps {
  view: MonthView
  lists: MoneyLists
}

const Quiet = ({ children }: { children: ReactNode }) => (
  <p className="py-3 text-muted-foreground">{children}</p>
)

const allEntries = (
  <SectionLink href="/money/entries" onPress={clearSearch}>
    All entries
  </SectionLink>
)

interface EntriesOfProps {
  date: DateKey
  lists: MoneyLists
  /** Not while a finger is still on its way through the days. What is there already is shown. */
  isWanted?: boolean
  /** How many are in sight at first. All of them unless told otherwise. */
  first?: number
  empty: string
}

function EntriesOf({ date, lists, isWanted = true, first = Infinity, empty }: EntriesOfProps) {
  const answer = useEntries({ on: date }, isWanted)
  if (answer.is === "loading") return <RowShapes />
  if (answer.is === "failed") return <TryAgain why={answer.why} onRetry={answer.retry} />
  const { entries, isToTheEnd, older } = answer
  if (entries.length === 0) return <Quiet>{empty}</Quiet>
  return (
    <>
      <ShowMore items={entries} first={first}>
        {(entry) => (
          <EntryRow
            {...{ entry, lists }}
            onPress={() => {
              openEntryToChange(entry)
            }}
          />
        )}
      </ShowMore>
      {!isToTheEnd && (
        <ListRow
          title={older.why === null ? "Show the rest of this day" : "Try again"}
          {...(older.why !== null && { note: older.why })}
          onPress={older.load}
        />
      )}
    </>
  )
}

interface OneDayProps {
  date: DateKey
  lists: MoneyLists
  onWhole: () => void
}

function OneDay({ date, lists, onWhole }: OneDayProps) {
  const settled = useSettled(date)
  return (
    <Section
      title={wholeDayText(date)}
      action={
        <Button variant="secondary" size="sm" className="px-2.5" onClick={onWhole}>
          Whole month
        </Button>
      }
    >
      <Box>
        <EntriesOf
          key={date}
          {...{ date, lists }}
          isWanted={settled === date}
          empty="Nothing on this day."
        />
      </Box>
    </Section>
  )
}

function Today({ view: { today, totals }, lists }: PartProps) {
  return (
    <Section title="Today" action={allEntries}>
      <Box>
        <TodaysSum spent={totals.byDay.find(({ date }) => date === today)?.everyday ?? 0} />
        <EntriesOf date={today} lists={lists} first={3} empty="Nothing added yet today." />
      </Box>
    </Section>
  )
}

/** What today cost against its share, which Home knows. Without a share there is no such line. */
function TodaysSum({ spent }: { spent: Paise }) {
  const home = useAnswerOfToday(timelineContracts.home, {})
  const write = useWriteAmount()
  const isThere = home.is === "there" && isKnown(home.data.snapshot)
  const { share, leftToday } = isThere
    ? safeToSpend(home.data.snapshot)
    : { share: 0, leftToday: 0 }
  const isOver = leftToday < 0
  return (
    <div className="grid gap-1.5 pt-2.5 pb-3">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <Amount value={spent} size="sum" />
        {share > 0 && (
          <span className="text-sm text-muted-foreground">
            {write(Math.abs(leftToday))} {isOver ? "over today’s share" : "left today"}
          </span>
        )}
      </p>
      {share > 0 && (
        <Meter
          label="Of today’s share"
          value={share - leftToday}
          max={share}
          tone={isOver ? "over" : "plain"}
        />
      )}
    </div>
  )
}

/** The largest expenses of a month that is over. */
function Biggest({ view: { month, today, biggest }, lists }: PartProps) {
  return (
    <Section title={`Biggest in ${monthText(month.name, today)}`} action={allEntries}>
      <Box>
        {biggest.length === 0 && <Quiet>No expenses in this month.</Quiet>}
        {biggest.map((entry) => (
          <EntryRow
            key={entry.id}
            {...{ entry, lists }}
            on={plainDayText(entry.date, today)}
            onPress={() => {
              openEntryToChange(entry)
            }}
          />
        ))}
      </Box>
    </Section>
  )
}

/** Main categories, the largest first. More can come back in one than was spent on it. */
function WhereItWent({ view: { totals, after }, lists }: PartProps) {
  const rows = totals.byCategory
    .filter(({ amount }) => amount !== 0)
    .map(({ id, amount }) => {
      const category = lists.categories.find((one) => one.id === id)
      return {
        ...{ id: id ?? "none", amount },
        name: category?.name ?? "No category",
        icon: category?.icon ?? "other",
      }
    })
  return (
    <Section
      title="Where it went"
      action={
        <SectionLink href="/settings/categories" label="Edit categories">
          Edit
        </SectionLink>
      }
    >
      <Box>
        {rows.length === 0 ? (
          <Quiet>
            {after === null ? "Nothing spent yet this month." : "Nothing spent in this month."}
          </Quiet>
        ) : (
          <ShowMore items={rows} first={4}>
            {({ name, icon, amount }) => (
              <ListRow
                lead={<RowMark name={icon} />}
                title={name}
                value={<Amount value={amount} />}
              />
            )}
          </ShowMore>
        )}
      </Box>
    </Section>
  )
}

const other = { refunds: "Refunds", "written-off": "Not paid back" }

/** One part for each account, and what no account paid on lines of its own. The sum is the month's. */
function HowPaid({ view, lists }: PartProps) {
  const lines = howPaid(view.totals)
  if (lines.length === 0) return null
  const accounts = lines.flatMap((line) => {
    const account = line.of === "account" && lists.accounts.find(({ id }) => id === line.accountId)
    return account ? [{ id: account.id, account, amount: line.amount }] : []
  })
  return (
    <Section title="How you paid">
      <Box>
        {accounts.length > 0 && (
          <div className="pt-3 pb-1">
            <SplitBar
              label="How you paid"
              parts={accounts.map(({ id, account: { name, colour }, amount }) => ({
                ...{ key: id, label: name, value: amount },
                colour: `account-${colour}` as const,
              }))}
            />
            <ShowMore items={accounts} first={4}>
              {(line) => <PaidWith {...line} lists={lists} />}
            </ShowMore>
          </div>
        )}
        {lines.map(
          ({ of, amount }) =>
            of !== "account" && (
              <ListRow key={of} isSlim title={other[of]} value={<Amount value={amount} />} />
            ),
        )}
      </Box>
    </Section>
  )
}

interface PaidWithProps {
  account: ListedAccount
  amount: Paise
  lists: MoneyLists
}

function PaidWith({ account, amount, lists }: PaidWithProps) {
  const { id, name, colour, typeId, closed } = account
  return (
    <ListRow
      lead={
        <RowMark
          name={lists.types.find((type) => type.id === typeId)?.icon ?? "other"}
          colour={colour}
        />
      }
      title={name}
      note={
        closed ? (
          "Closed"
        ) : (
          <>
            <Balance account={account} quiet /> now
          </>
        )
      }
      value={<Amount value={amount} />}
      // The stack holds what can be spent from. Others have only their entries to show.
      href={`${mayBeUsual(account) ? "/money/accounts" : "/money/entries"}?show=${id}`}
      onPress={clearSearch}
    />
  )
}

const moreOrLess = (change: Paise) => (change < 0 ? "less" : "more")

/** The month against the same days of the one before, once that one was tracked from its start. */
function AgainstLast({ view, lists }: PartProps) {
  const write = useWriteAmount()
  const found = againstLastMonth(view)
  if (found === null) return null
  const { change, most, quietDays } = found
  const before = view.after === null ? "last month" : "the month before"
  const nameOf = (id: string | null) =>
    lists.categories.find((one) => one.id === id)?.name ?? "No category"
  return (
    <Section title={`Against ${before}`}>
      <Box>
        <div className="grid gap-1.5 py-3 [&_b]:font-semibold">
          {change === 0 ? (
            <p>About the same as by the same day {before}.</p>
          ) : (
            <p>
              <b>
                {write(Math.abs(change))} {moreOrLess(change)}
              </b>{" "}
              than by the same day {before}.
            </p>
          )}
          {most !== null && (
            <p>
              The biggest change is <b>{nameOf(most.id)}</b>, {write(Math.abs(most.change))}{" "}
              {moreOrLess(most.change)}.
            </p>
          )}
          {quietDays === 0 ? (
            <p>You spent something every day.</p>
          ) : (
            <p>
              <b>
                {quietDays} {quietDays === 1 ? "day" : "days"}
              </b>{" "}
              with no everyday spending.
            </p>
          )}
        </div>
      </Box>
    </Section>
  )
}
