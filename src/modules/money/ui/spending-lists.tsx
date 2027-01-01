"use client"

import type { ReactNode } from "react"
import { openEntryToChange } from "@/client/stores/entry"
import { clearSearch } from "@/client/stores/entry-search"
import { useAnswerOfToday } from "@/client/use-answer"
import { Amount } from "@/components/patterns/amount"
import { Box } from "@/components/patterns/box"
import { ListRow, RowMark } from "@/components/patterns/list-row"
import { Meter } from "@/components/patterns/meter"
import { Section } from "@/components/patterns/section"
import { SectionLink } from "@/components/patterns/section-link"
import { ShowMore } from "@/components/patterns/show-more"
import { SplitBar } from "@/components/patterns/split-bar"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import { monthText, plainDayText, wholeDayText } from "@/components/text/day"
import { Button } from "@/components/ui/button"
import { isKnown, safeToSpend, timelineContracts } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import {
  againstLastMonth,
  budgetTone,
  howPaid,
  type ListedAccount,
  mayBeUsual,
  type MonthDay,
  type MonthView,
  type MoneyLists,
} from "../domain"
import { iconOf } from "./account-type"
import { Balance } from "./balance"
import { asAdded } from "./as-added"
import { useBudgetWords } from "./budget-words"
import { moreOrLess } from "./change-text"
import { EntryRow } from "./entry-row"
import { EntryRows } from "./entry-rows"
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
        <EntryRows
          key={date}
          of={{ on: date }}
          lists={lists}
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
        <EntryRows of={{ on: today }} lists={lists} first={3} empty="Nothing added yet today." />
      </Box>
    </Section>
  )
}

/** What today cost against its share, which Home knows. Without a share there is no such line. */
function TodaysSum({ spent }: { spent: Paise }) {
  const home = useAnswerOfToday(timelineContracts.home, {})
  const write = useWriteAmount()
  const { hidden } = usePreferences()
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
            {write(Math.abs(leftToday))}{" "}
            {hidden ? "over or under today’s share" : isOver ? "over today’s share" : "left today"}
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
function WhereItWent({ view: { month, trackingSince, totals, after }, lists }: PartProps) {
  const words = useBudgetWords()
  const known = asAdded(month, trackingSince)
  const rows = totals.byCategory
    .filter(({ amount }) => amount !== 0)
    .map(({ id, amount, largestBill }) => {
      const category = lists.categories.find((one) => one.id === id)
      // Nobody knows what the budget of an older month was.
      const budget = after === null && category?.hidden === false ? category.budget : null
      const tone = budget === null ? "plain" : budgetTone(budget, amount, largestBill)
      return {
        ...{ id: id ?? "none", amount, icon: category?.icon ?? "other" },
        // What has no category has no page either.
        row: {
          ...(category !== undefined && {
            href: `/money/category?id=${category.id}${after === null ? "" : `&month=${month.start}`}`,
          }),
          title: category?.name ?? "No category",
          ...(budget !== null && {
            used: { value: amount, max: budget, tone },
            note: `${words(budget, amount, tone)}${known}`,
          }),
        },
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
            {({ icon, amount, row }) => (
              <ListRow {...row} lead={<RowMark name={icon} />} value={<Amount value={amount} />} />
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
  const { id, name, colour, closed } = account
  return (
    <ListRow
      lead={<RowMark name={iconOf(lists, account)} colour={colour} />}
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
      // The stack holds what can be spent from. Any other has only its own page.
      href={mayBeUsual(account) ? `/money/accounts?show=${id}` : `/money/account?id=${id}`}
    />
  )
}

/** The month against the same days of the one before, once that one was tracked from its start. */
function AgainstLast({ view, lists }: PartProps) {
  const write = useWriteAmount()
  const { hidden } = usePreferences()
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
                {write(Math.abs(change))} {moreOrLess(change, hidden)}
              </b>{" "}
              than by the same day {before}.
            </p>
          )}
          {most !== null && (
            <p>
              The biggest change is <b>{nameOf(most.id)}</b>, {write(Math.abs(most.change))}{" "}
              {moreOrLess(most.change, hidden)}.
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
