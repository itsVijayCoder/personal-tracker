"use client"

import { useAnswerOfToday } from "@/client/use-answer"
import { Box } from "@/components/patterns/box"
import { RowShapes } from "@/components/patterns/rows-loading"
import { Section } from "@/components/patterns/section"
import { SkyFigure } from "@/components/patterns/sky-figure"
import { TrendLine } from "@/components/patterns/trend-line"
import { TryAgain } from "@/components/patterns/try-again"
import { useSheet } from "@/components/patterns/use-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import { monthText, plainDayText, shortMonthText } from "@/components/text/day"
import { debtOf, nextPayment, timelineContracts } from "@/modules/timeline/domain"
import { type DateKey, daysBetween } from "@/shared/date"
import {
  type AccountView,
  behaviourOf,
  type ListedAccount,
  manyEntries,
  moneyContracts,
  type MoneyLists,
} from "../domain"
import { AccountActions } from "./account-actions"
import { accountNote } from "./account-note"
import { CardBill } from "./card-bill"
import { changeText } from "./change-text"
import { EntryRows } from "./entry-rows"
import { AccountSheet } from "./later"
import { LoanPayoff } from "./loan-payoff"

interface OneAccountProps {
  account: ListedAccount
  lists: MoneyLists
}

/** Everything about one account below its name. */
export function OneAccount({ account, lists }: OneAccountProps) {
  const { id, name, balance, behaviour, card, closed } = account
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  const home = useAnswerOfToday(timelineContracts.home, {})
  const past = useAnswerOfToday(moneyContracts.account, { id })
  const sheet = useSheet<ListedAccount | null>()
  const snapshot = home.is === "there" ? home.data.snapshot : null
  const { owes, addsInterest } = behaviourOf(behaviour)
  // While it is hidden, only what every account of this kind would say.
  const isOwed = owes && (hidden || balance < 0)
  const about = [
    isOwed && "Owed now",
    accountNote(account, snapshot, { write, hidden }) ?? (balance > 0 && !hidden && "In credit"),
  ].filter((words) => words !== false)
  // One at zero that will be borrowed from again, also today, has something to pay off as well.
  const paysOff =
    balance < 0 ||
    (snapshot !== null &&
      (debtOf(snapshot).loans.some(({ id: loanId }) => loanId === id) ||
        nextPayment(snapshot, id) !== null))
  const count = past.is === "there" ? past.data.entries : undefined

  return (
    <>
      <SkyFigure
        value={owes ? Math.abs(balance) : balance}
        below={
          <span className="text-base font-normal text-muted-foreground">
            {about.map((words) => `${words}.`).join(" ")}
          </span>
        }
      />
      <div className="mt-3.5">
        <AccountActions {...{ account, lists, snapshot }} onEdit={sheet.show} />
      </div>
      <div className="wide:grid wide:grid-cols-2 wide:gap-x-8.5">
        <div className="min-w-0">
          <Section title="Six months">
            <Box>
              {past.is === "loading" ? (
                <RowShapes />
              ) : past.is === "failed" ? (
                <TryAgain why={past.why} onRetry={past.retry} />
              ) : (
                <SixMonths view={past.data} {...{ name, owes }} />
              )}
            </Box>
          </Section>
          {card !== null && !closed && <CardBill {...{ account, home, lists }} />}
          {addsInterest && !closed && paysOff && <LoanPayoff {...{ account, home, lists }} />}
        </div>
        <div className="min-w-0">
          <Section title="Entries" action={count === undefined ? undefined : countText(count)}>
            <Box>
              <EntryRows
                of={{ show: id }}
                {...{ lists }}
                first={6}
                total={count === manyEntries ? undefined : count}
                here={name}
                empty="No entries yet."
              />
            </Box>
          </Section>
        </div>
      </div>
      <AccountSheet sheet={sheet} />
    </>
  )
}

/** Nobody counts any further than that. */
const countText = (count: number) =>
  count === manyEntries ? `${count.toLocaleString("en-IN")} or more` : String(count)

interface SixMonthsProps {
  view: AccountView
  name: string
  owes: boolean
}

function SixMonths({ view: { today, months, balances }, name, owes }: SixMonthsProps) {
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  const start = balances[0]?.date ?? today
  const known = balances.flatMap(({ date, amount }) =>
    // What is owed is drawn above the line, as it is said without a minus.
    amount === null ? [] : { date, value: owes ? 0 - amount : amount },
  )
  const placeOf = (date: DateKey) =>
    daysBetween(start, date) / Math.max(1, daysBetween(start, today))
  const on = (date: DateKey) => known.findLast((step) => step.date <= date)?.value ?? null
  const nameOf = (at: number) => shortMonthText(months[at]?.name ?? "", today)

  const ends = months.slice(0, -1).map(({ name: month, end }, at) => ({
    ...{ name: `End of ${monthText(month, today)}`, at: placeOf(end), value: on(end) },
    // A month begins where the one before ends.
    label: nameOf(at + 1),
  }))
  const points = [
    { name: plainDayText(start, today), at: 0, value: on(start), label: nameOf(0) },
    ...ends,
    { name: "Now", at: 1, value: on(today) },
  ]
  const [first] = known
  return (
    <div className="py-3.5">
      <TrendLine
        title={`${name} over six months`}
        points={points}
        steps={known.map(({ date, value }) => ({ at: placeOf(date), value }))}
      />
      <p className="mt-2 text-sm text-muted-foreground">
        {changeText(
          {
            from: first === undefined || first.date === today ? undefined : first.value,
            to: on(today) ?? 0,
            when:
              first === undefined || first.date === start
                ? "six months ago"
                : `on ${plainDayText(first.date, today)}`,
          },
          { write, hidden },
        )}
      </p>
    </div>
  )
}
