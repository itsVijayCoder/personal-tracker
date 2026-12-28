"use client"

import { useState } from "react"
import { useAnswerOfToday } from "@/client/use-answer"
import { Amount } from "@/components/patterns/amount"
import { Box } from "@/components/patterns/box"
import { ChoiceRow } from "@/components/patterns/choice-row"
import { ListRow } from "@/components/patterns/list-row"
import { RowShapes } from "@/components/patterns/rows-loading"
import { Section } from "@/components/patterns/section"
import { TrendLine } from "@/components/patterns/trend-line"
import { TryAgain } from "@/components/patterns/try-again"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { monthText } from "@/components/text/day"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import {
  behaviourOf,
  differenceOf,
  haveIn,
  type MoneyHistory,
  type MoneyLists,
  moneyContracts,
  overTime,
  oweIn,
  type Wealth,
  wealthIn,
} from "../domain"

const views = [
  { value: "have", label: "Have" },
  { value: "owe", label: "Owe" },
  { value: "difference", label: "Difference" },
] as const
type View = (typeof views)[number]["value"]

const amountOf: Record<View, (wealth: Wealth) => Paise> = {
  have: haveIn,
  owe: oweIn,
  difference: differenceOf,
}

/** The last six months of what is had and owed, and what it is made of now. */
export function OverTime({ lists }: { lists: MoneyLists }) {
  const history = useAnswerOfToday(moneyContracts.history, {})
  const [view, setView] = useState<View>("have")
  return (
    <Section title="Over time">
      <Box>
        <div className="py-3.5">
          <ChoiceRow label="Show" options={views} value={view} onChange={setView} />
          {history.is === "loading" ? (
            <RowShapes />
          ) : history.is === "failed" ? (
            <TryAgain why={history.why} onRetry={history.retry} />
          ) : (
            <Trend history={history.data} {...{ lists, view }} />
          )}
        </div>
        <MadeOf wealth={wealthIn([...lists.accounts, ...lists.people])} />
      </Box>
    </Section>
  )
}

const shortMonth = (month: string, today: DateKey) => monthText(month, today).slice(0, 3)

interface TrendProps {
  history: MoneyHistory
  lists: MoneyLists
  view: View
}

function Trend({ history, lists, view }: TrendProps) {
  const write = useWriteAmount()
  const { today } = history
  const found = overTime(history, lists)
  // The lists and the history are read again after a change, one a moment before the other.
  if (found === null) return <RowShapes />

  const points = found.points.map(({ month, wealth }, at) => ({
    ...(at === found.points.length - 1
      ? { name: "Now", label: "Now" }
      : { name: `End of ${monthText(month, today)}`, label: shortMonth(month, today) }),
    value: wealth && amountOf[view](wealth),
  }))
  const first = points.findIndex(({ value }) => value !== null)
  const [from, to] = [points[first]?.value, points.at(-1)?.value]
  const since = found.points[first]?.month
  const when =
    first === 0 || since === undefined
      ? "six months ago"
      : `at the end of ${monthText(since, today)}`
  const added = lists.accounts.filter(
    ({ id, behaviour }) =>
      found.addedLater.includes(id) &&
      (view === "difference" || behaviourOf(behaviour).owes === (view === "owe")),
  )
  return (
    <>
      <div className="mt-3.5">
        <TrendLine
          title={`${views.find(({ value }) => value === view)?.label} over time`}
          points={points}
        />
      </div>
      <div className="mt-2 grid gap-1 text-sm text-muted-foreground">
        <p>
          {from == null || to == null || first === points.length - 1
            ? "This grows month by month."
            : from === to
              ? `The same as ${when}.`
              : `${write(Math.abs(to - from))} ${to > from ? "more" : "less"} than ${when}.`}
        </p>
        {added.length > 0 && <p>{addedText(added.map(({ name }) => name))}</p>}
      </div>
    </>
  )
}

function addedText(names: readonly string[]): string {
  const [last, ...others] = names.toReversed()
  return others.length === 0
    ? `${last} was added on the way, and counts from then on.`
    : `${others.toReversed().join(", ")} and ${last} were added on the way, and count from then on.`
}

/** The parts of now. Those above the last one add up to it. */
function MadeOf({ wealth }: { wealth: Wealth }) {
  const { inAccounts, owedToYou, youOwe, cards, loans } = wealth
  const rows = [
    { name: "In your accounts", amount: inAccounts },
    { name: "Owed to you", amount: owedToYou },
    { name: "You owe people", amount: youOwe },
    { name: "Credit cards", amount: cards },
    { name: "Loans", amount: loans },
  ].filter(({ amount }, at) => at === 0 || amount !== 0)
  return [...rows, { name: "Difference", amount: differenceOf(wealth) }].map(({ name, amount }) => (
    <ListRow key={name} isSlim tone="sum" title={name} value={<Amount value={amount} />} />
  ))
}
