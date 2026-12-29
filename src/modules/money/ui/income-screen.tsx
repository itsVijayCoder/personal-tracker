"use client"

import { type ReactNode, Suspense } from "react"
import { type Answer, useAnswerOfToday } from "@/client/use-answer"
import { PairedBars } from "@/components/patterns/paired-bars"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import { monthText, plainDayText, shortMonthText } from "@/components/text/day"
import type { Paise } from "@/shared/money"
import { isWholeMonth, type MoneyHistory, moneyContracts, type MonthView } from "../domain"
import {
  type AskedMonth,
  MonthFigure,
  noMonthYet,
  NoMonth,
  showMonth,
  useAskedMonth,
} from "./asked-month"
import { IncomeLists } from "./later"
import { MoneySky } from "./money-sky"

interface IncomeScreenProps {
  /** Adds an expense, an income or a transfer. */
  buttons: ReactNode
}

/** What came in and what became of it. The month is in the address, as on Spending. */
export const IncomeScreen = ({ buttons }: IncomeScreenProps) => (
  <Suspense fallback={<Month month={noMonthYet} {...{ buttons }} />}>
    <Asked buttons={buttons} />
  </Suspense>
)

const Asked = ({ buttons }: IncomeScreenProps) => (
  <Month month={useAskedMonth()} buttons={buttons} />
)

function Month({ month, buttons }: IncomeScreenProps & { month: AskedMonth }) {
  const history = useAnswerOfToday(moneyContracts.history, {})
  const words = { write: useWriteAmount(), ...usePreferences() }
  const { view } = month
  return (
    <>
      <MoneySky
        current="/money/income"
        chart={<SixMonths history={history} chosen={view?.month.start ?? ""} />}
      >
        <MonthFigure
          month={month}
          what="Received"
          figure={(view) => ({ value: view.totals.income, below: leftText(view, words) })}
        />
      </MoneySky>
      <div className="mt-3.5">{buttons}</div>
      {view === null ? (
        <NoMonth answer={month.answer} use="what came in and where it goes" />
      ) : (
        <IncomeLists {...{ view, history }} />
      )}
    </>
  )
}

/** What is left of the income, or by how much it was not enough. */
function leftText(
  { today, month, after, trackingSince, totals: { income, notSpentYet } }: MonthView,
  { write, hidden }: { write: (amount: Paise) => string; hidden: boolean },
): string {
  const amount = write(Math.abs(notSpentYet))
  if (hidden) return `${amount} left or short`
  // What came in before the first day is not known, so this is not all of the month.
  const since = isWholeMonth(month, trackingSince)
    ? ""
    : trackingSince !== null && trackingSince <= month.end
      ? ` since ${plainDayText(trackingSince, today)}, when you began`
      : ", of what you added here"
  if (notSpentYet < 0) return `${amount} more went out${since}`
  if (after === null) return `${amount} not spent yet${since}`
  const share = income > 0 ? `, ${Math.floor((notSpentYet * 100) / income)}%` : ""
  return `${amount} kept${share}${since}`
}

const names = ["Came in", "Went out"] as const

interface SixMonthsProps {
  history: Answer<MoneyHistory>
  chosen: string
}

/** What came in and went out in each of the last months. Money to a loan went out as well. */
function SixMonths({ history, chosen }: SixMonthsProps) {
  const { months, today } = history.is === "there" ? history.data : { months: [], today: null }
  return (
    <PairedBars
      title="Six months"
      names={names}
      pairs={months.map(({ start, name, flows }) => ({
        key: start,
        label: today === null ? "" : shortMonthText(name, today),
        name: today === null ? "" : monthText(name, today),
        values: flows && [flows.income, flows.spending + flows.toLoans],
      }))}
      value={chosen}
      onChange={showMonth}
    />
  )
}
