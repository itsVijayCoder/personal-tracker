"use client"

import { clearSearch } from "@/client/stores/entry-search"
import { type Answer, useAnswerOfToday } from "@/client/use-answer"
import { Amount } from "@/components/patterns/amount"
import { Box } from "@/components/patterns/box"
import { ListRow, RowMark } from "@/components/patterns/list-row"
import { RowShapes } from "@/components/patterns/rows-loading"
import { Section } from "@/components/patterns/section"
import { SectionLink } from "@/components/patterns/section-link"
import { ShowMore } from "@/components/patterns/show-more"
import { PartKey, SplitBar } from "@/components/patterns/split-bar"
import { TryAgain } from "@/components/patterns/try-again"
import { wholeDayText } from "@/components/text/day"
import { type Expected, expectedIn, project, timelineContracts } from "@/modules/timeline/domain"
import { type DateKey, daysBetween } from "@/shared/date"
import { type IncomePart, type MoneyHistory, type MonthView, whereItGoes } from "../domain"
import { EntryRows } from "./entry-rows"
import { WithLists } from "./with-lists"

interface IncomeListsProps {
  view: MonthView
  history: Answer<MoneyHistory>
}

/** Below the bars: what will come, what came, and where it goes. */
export function IncomeLists({ view, history }: IncomeListsProps) {
  const isNow = view.after === null
  return (
    <div className="wide:grid wide:grid-cols-2 wide:gap-x-8.5">
      <div className="min-w-0">
        {history.is === "failed" && (
          <Section title="Six months">
            <Box>
              <TryAgain why={history.why} onRetry={history.retry} />
            </Box>
          </Section>
        )}
        {isNow && (
          <Section title="Expected next">
            <Box>
              <ExpectedNext />
            </Box>
          </Section>
        )}
        <CameIn {...{ view, isNow }} />
      </div>
      <div className="min-w-0">
        <WhereItGoes {...{ view, isNow }} />
      </div>
    </div>
  )
}

/** The income of the next thirty days, and what is late. It is in no figure until it came. */
function ExpectedNext() {
  const home = useAnswerOfToday(timelineContracts.home, {})
  if (home.is === "loading") return <RowShapes />
  if (home.is === "failed") return <TryAgain why={home.why} onRetry={home.retry} />
  const { snapshot } = home.data
  const rows = expectedIn(project(snapshot))
  if (rows.length === 0)
    return (
      <ListRow
        title="Nothing expected"
        note="Add your salary as money in that repeats"
        href="/money/bills"
      />
    )
  return (
    <ShowMore items={rows}>
      {(row) => (
        <ListRow
          lead={<RowMark name="plus" colour="blue" />}
          title={row.name}
          note={whenText(row, snapshot.today)}
          value={<Amount value={row.amount} tone="in" sign="always" />}
          href="/money/bills"
        />
      )}
    </ShowMore>
  )
}

function whenText({ date, isLate }: Expected, today: DateKey): string {
  const days = daysBetween(today, date)
  const when = isLate
    ? "not in yet"
    : days === 0
      ? "today"
      : days === 1
        ? "tomorrow"
        : `in ${String(days)} days`
  return `${wholeDayText(date)}, ${when}`
}

interface PartProps {
  view: MonthView
  isNow: boolean
}

const CameIn = ({ view: { month }, isNow }: PartProps) => (
  <Section
    title="Came in"
    action={
      <SectionLink href="/money/entries?show=in" label="All income" onPress={clearSearch}>
        All
      </SectionLink>
    }
  >
    <Box>
      <WithLists>
        {(lists) => (
          <EntryRows
            key={month.start}
            of={{ show: "in", from: month.start, to: month.end }}
            lists={lists}
            first={5}
            empty={isNow ? "Nothing received yet." : "Nothing received in this month."}
          />
        )}
      </WithLists>
    </Box>
  </Section>
)

const looks = {
  bills: { label: "Bills and subscriptions", colour: "part-1" },
  everyday: { label: "Everyday spending", colour: "part-2" },
  loans: { label: "Debt payments", colour: "part-3" },
  saved: { label: "Saved", colour: "part-5" },
  lent: { label: "Lent", colour: "part-6" },
  left: { label: "Kept", colour: "part-4" },
} as const satisfies Record<IncomePart["to"], object>

/** One bar of the parts that are there. The list has every one, and adds up to the income. */
function WhereItGoes({ view: { totals }, isNow }: PartProps) {
  const parts = whereItGoes(totals).map(({ to, amount }) => ({
    ...{ key: to, value: amount, ...looks[to] },
    ...(to === "left" && isNow && { label: "Not spent yet" }),
  }))
  const drawn = parts.filter(({ value }) => value > 0)
  return (
    <Section title="Where it goes">
      <Box>
        {drawn.length > 0 && (
          <div className="pt-3.5 pb-1.5">
            <SplitBar label="Where it goes" parts={drawn} />
          </div>
        )}
        {parts.map(({ key, label, colour, value }) => (
          <ListRow
            key={key}
            isSlim
            lead={<PartKey colour={colour} />}
            title={label}
            value={<Amount value={value} />}
          />
        ))}
      </Box>
    </Section>
  )
}
