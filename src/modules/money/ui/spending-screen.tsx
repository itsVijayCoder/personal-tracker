"use client"

import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { type ReactNode, Suspense, useState } from "react"
import { now, zoneHere } from "@/client/clock"
import { type Answer, useAnswerOfToday } from "@/client/use-answer"
import { BetweenArrows } from "@/components/patterns/between-arrows"
import { Box } from "@/components/patterns/box"
import { RowsLoading } from "@/components/patterns/rows-loading"
import { SkyFigure } from "@/components/patterns/sky-figure"
import { EmptySkyline, Skyline } from "@/components/patterns/skyline"
import { TryAgain } from "@/components/patterns/try-again"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import { monthText, plainDayText, wholeDayText } from "@/components/text/day"
import { buttonVariants } from "@/components/ui/button"
import { type DateKey, dateKey, todayIn } from "@/shared/date"
import { type Paise, rupees } from "@/shared/money"
import { type MonthDay, monthDays, monthNamed, type MonthView, moneyContracts } from "../domain"
import { SpendingLists } from "./later"
import { MoneySky } from "./money-sky"

interface SpendingScreenProps {
  /** Adds an expense, an income or a transfer. */
  buttons: ReactNode
}

/** Where a month went. The month is in the address, which a fixed page does not know at first. */
export const SpendingScreen = ({ buttons }: SpendingScreenProps) => (
  <Suspense fallback={<Month month={{ is: "loading" }} {...{ buttons }} />}>
    <AskedMonth buttons={buttons} />
  </Suspense>
)

function AskedMonth({ buttons }: SpendingScreenProps) {
  const start = dateKey.safeParse(useSearchParams().get("month")).data
  const month = useAnswerOfToday(moneyContracts.month, start === undefined ? {} : { start })
  return <Month {...{ month, start, buttons }} />
}

function showMonth(start: DateKey) {
  window.history.replaceState(null, "", `${window.location.pathname}?month=${start}`)
}

interface MonthProps extends SpendingScreenProps {
  month: Answer<MonthView>
  /** The first day of the month that is asked for, or none for this one. */
  start?: DateKey | undefined
}

function Month({ month, start, buttons }: MonthProps) {
  /** A day belongs to its month, and is forgotten with it. */
  const [picked, setPicked] = useState<{ of: DateKey; day: number } | null>(null)
  const view = month.is === "there" && month.data.trackingSince !== null ? month.data : null
  const days = view === null ? [] : monthDays(view)
  const day = view !== null && picked?.of === view.month.start ? picked.day : null
  const chosen = day === null ? undefined : days[day]

  return (
    <>
      <MoneySky
        current="/money"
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
        {chosen === undefined ? <Whole {...{ month, view, start }} /> : <OfDay day={chosen} />}
      </MoneySky>
      <div className="mt-3.5">{buttons}</div>
      {view !== null ? (
        <SpendingLists
          {...{ view, chosen }}
          onWhole={() => {
            setPicked(null)
          }}
        />
      ) : (
        <div className="mt-6">
          {month.is === "loading" ? (
            <RowsLoading />
          ) : (
            <Box>
              {month.is === "failed" ? (
                <TryAgain why={month.why} onRetry={month.retry} />
              ) : (
                <div className="py-4">
                  <p>Add the account you spend from, and this says where your money went.</p>
                  <Link href="/settings/accounts" className={buttonVariants({ className: "mt-3" })}>
                    Add an account
                  </Link>
                </div>
              )}
            </Box>
          )}
        </div>
      )}
    </>
  )
}

interface WholeProps extends Pick<MonthProps, "month" | "start"> {
  view: MonthView | null
}

/** The figure of the whole month. Its arrows stay where they are while another one is read. */
function Whole({ month, start, view }: WholeProps) {
  const isNow = view === null ? start === undefined : view.after === null
  const name = view?.month.name ?? (start && monthNamed(start))
  const to = (beside: DateKey | null | undefined) =>
    beside == null
      ? null
      : () => {
          showMonth(beside)
        }
  return (
    <SkyFigure
      above={
        <BetweenArrows
          before={{ label: "Month before", onPress: to(view?.before) }}
          after={{ label: "Month after", onPress: to(view?.after) }}
        >
          {isNow || name === undefined
            ? "Spent this month"
            : `Spent in ${monthText(name, view?.today ?? todayIn(now(), zoneHere()))}`}
        </BetweenArrows>
      }
      {...(view !== null && { value: view.totals.spending })}
      {...(month.is === "loading" && { value: null })}
      below={view === null ? month.is !== "loading" && "Not known yet" : spanText(view)}
    />
  )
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
