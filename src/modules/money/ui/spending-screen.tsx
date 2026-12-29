"use client"

import { type ReactNode, Suspense, useState } from "react"
import { useAnswerOfToday } from "@/client/use-answer"
import { SkyFigure } from "@/components/patterns/sky-figure"
import { EmptySkyline, Skyline } from "@/components/patterns/skyline"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import { plainDayText, wholeDayText } from "@/components/text/day"
import type { DateKey } from "@/shared/date"
import { type Paise, rupees } from "@/shared/money"
import { billsToCome, timelineContracts } from "@/modules/timeline/domain"
import {
  budgetWarmth,
  isWholeMonth,
  leftOfBudget,
  type MonthDay,
  monthDays,
  type MonthView,
} from "../domain"
import { type AskedMonth, MonthFigure, noMonthYet, NoMonth, useAskedMonth } from "./asked-month"
import { useBudgetWords } from "./budget-words"
import { SpendingLists } from "./later"
import { MoneySky } from "./money-sky"
import { useLists } from "./use-lists"

interface SpendingScreenProps {
  /** Adds an expense, an income or a transfer. */
  buttons: ReactNode
}

/** Where a month went. The month is in the address, which a fixed page does not know at first. */
export const SpendingScreen = ({ buttons }: SpendingScreenProps) => (
  <Suspense fallback={<Month month={noMonthYet} {...{ buttons }} />}>
    <Asked buttons={buttons} />
  </Suspense>
)

const Asked = ({ buttons }: SpendingScreenProps) => (
  <Month month={useAskedMonth()} buttons={buttons} />
)

interface MonthProps extends SpendingScreenProps {
  month: AskedMonth
}

function Month({ month, buttons }: MonthProps) {
  /** A day belongs to its month, and is forgotten with it. */
  const [picked, setPicked] = useState<{ of: DateKey; day: number } | null>(null)
  const { view } = month
  const days = view === null ? [] : monthDays(view)
  const day = view !== null && picked?.of === view.month.start ? picked.day : null
  const chosen = day === null ? undefined : days[day]
  const budget = useMonthlyBudget(view)

  return (
    <>
      <MoneySky
        current="/money"
        warmth={chosen === undefined ? (budget?.warmth ?? 0) : 0}
        chart={
          view === null ? (
            <EmptySkyline />
          ) : (
            <Days
              key={view.month.start}
              {...{ view, days, day }}
              onChange={(chosen) => {
                setPicked({ of: view.month.start, day: chosen })
              }}
            />
          )
        }
      >
        {chosen === undefined ? (
          <MonthFigure
            month={month}
            what="Spent"
            figure={(view) => ({
              value: view.totals.spending,
              below: budget?.below ?? spanText(view),
            })}
          />
        ) : (
          <OfDay day={chosen} />
        )}
      </MoneySky>
      <div className="mt-3.5">{buttons}</div>
      {view === null ? (
        <NoMonth answer={month.answer} use="where your money went" />
      ) : (
        <SpendingLists
          {...{ view, chosen }}
          onWhole={() => {
            setPicked(null)
          }}
        />
      )}
    </>
  )
}

/**
 * The budget of this month, with the bills that are still to come, which Home knows. None for a
 * month that is over or was not seen from its first day: nobody knows what was left of that one.
 */
function useMonthlyBudget(view: MonthView | null): { below: string; warmth: number } | null {
  const lists = useLists()
  const home = useAnswerOfToday(timelineContracts.home, {})
  const write = useWriteAmount()
  const words = useBudgetWords()
  const { hidden } = usePreferences()
  const budget = lists.is === "there" ? lists.data.monthlyBudget : null
  if (view === null || budget === null || view.after !== null) return null
  const { today, month, trackingSince, totals } = view
  if (!isWholeMonth(month, trackingSince)) return null

  const spent = totals.spending
  const said = words(budget, spent, { isWhole: true })
  if (home.is !== "there") {
    const rest = home.is === "failed" ? ", before bills to come" : ""
    return { below: said + rest, warmth: budgetWarmth(budget, spent, 0) }
  }
  const toCome = billsToCome(home.data.snapshot.items, today, month.end)
  // Whether it covers the bills would tell of an amount.
  const rest =
    toCome === 0
      ? ""
      : leftOfBudget(budget, spent) >= toCome && !hidden
        ? `, ${write(toCome)} of it for bills`
        : `, with ${write(toCome)} of bills to come`
  return { below: said + rest, warmth: budgetWarmth(budget, spent, toCome) }
}

/** Which days the figure is about. */
function spanText({ today, month: { start, end }, trackingSince }: MonthView): string {
  if (trackingSince !== null && trackingSince > start && trackingSince <= end)
    return `since ${plainDayText(trackingSince, today)}, when you began`
  return `${plainDayText(start, today)} to ${plainDayText(end, today)}`
}

/** All that was spent on a day, bills too, which its bar leaves out. */
function OfDay({ day: { date, spending, everyday } }: { day: MonthDay }) {
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  const bills = (spending ?? 0) - (everyday ?? 0)
  return (
    <SkyFigure
      above={wholeDayText(date)}
      {...(spending !== null && { value: spending })}
      isFollowing
      below={
        spending === null
          ? "Not known"
          : bills !== 0
            ? `with ${write(bills)} of bills`
            : spending < 0 && !hidden
              ? "more came back than you spent"
              : "everyday spending"
      }
    />
  )
}

const near = rupees(10)
/** Nobody needs a usual day to the rupee. */
const roughly = (amount: Paise): Paise => Math.round(amount / near) * near

interface DaysProps {
  view: MonthView
  days: readonly MonthDay[]
  day: number | null
  onChange: (day: number) => void
}

function Days({ view: { today, usualDay }, days, day, onChange }: DaysProps) {
  const write = useWriteAmount()
  const usual = roughly(usualDay ?? 0)
  return (
    <Skyline
      title="Everyday spending by day"
      days={days.map(({ date, everyday }, at) => ({
        amount: everyday,
        name: wholeDayText(date, "long"),
        ...(at % 7 === 0 && { label: plainDayText(date, today) }),
        isToday: date === today,
      }))}
      value={day}
      onChange={onChange}
      whole="Whole month"
      guide={usual > 0 ? { amount: usual, label: `Usual day ${write(usual)}` } : undefined}
    />
  )
}
