"use client"

import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { now, zoneHere } from "@/client/clock"
import { type Answer, useAnswerOfToday } from "@/client/use-answer"
import { BetweenArrows } from "@/components/patterns/between-arrows"
import { Box } from "@/components/patterns/box"
import { RowsLoading } from "@/components/patterns/rows-loading"
import { SkyFigure } from "@/components/patterns/sky-figure"
import { TryAgain } from "@/components/patterns/try-again"
import { monthText } from "@/components/text/day"
import { buttonVariants } from "@/components/ui/button"
import { type DateKey, dateKey, todayIn } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { monthNamed, type MonthView, moneyContracts } from "../domain"

/** The month that the address asks for. */
export interface AskedMonth {
  answer: Answer<MonthView>
  /** The first day of the month that is asked for, or none for this one. */
  start?: DateKey | undefined
  /** What is known of it. Null while nothing is, also where nothing was ever tracked. */
  view: MonthView | null
}

/** What a page shows before it can read its address. */
export const noMonthYet: AskedMonth = { answer: { is: "loading" }, view: null }

export function useAskedMonth(): AskedMonth {
  const start = dateKey.safeParse(useSearchParams().get("month")).data
  const answer = useAnswerOfToday(moneyContracts.month, start === undefined ? {} : { start })
  const view = answer.is === "there" && answer.data.trackingSince !== null ? answer.data : null
  return { answer, start, view }
}

export function showMonth(start: string) {
  window.history.replaceState(null, "", `${window.location.pathname}?month=${start}`)
}

interface MonthFigureProps {
  month: AskedMonth
  /** What the figure is: "Spent" of "Spent this month" and "Spent in November". */
  what: string
  /** Of a month that is known, with what it means. */
  figure: (view: MonthView) => { value: Paise; below: string }
}

/** The figure of a whole month. Its arrows stay where they are while another one is read. */
export function MonthFigure({ month: { answer, start, view }, what, figure }: MonthFigureProps) {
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
            ? `${what} this month`
            : `${what} in ${monthText(name, view?.today ?? todayIn(now(), zoneHere()))}`}
        </BetweenArrows>
      }
      {...(answer.is === "loading" && { value: null })}
      {...(view === null ? { below: answer.is !== "loading" && "Not known yet" } : figure(view))}
    />
  )
}

/** Stands below the figure of a month that is not known. */
export function NoMonth({ answer, use }: { answer: AskedMonth["answer"]; use: string }) {
  return (
    <div className="mt-6">
      {answer.is === "loading" ? (
        <RowsLoading />
      ) : (
        <Box>
          {answer.is === "failed" ? (
            <TryAgain why={answer.why} onRetry={answer.retry} />
          ) : (
            <div className="py-4">
              <p>Add the account you spend from, and this says {use}.</p>
              <Link href="/settings/accounts" className={buttonVariants({ className: "mt-3" })}>
                Add an account
              </Link>
            </div>
          )}
        </Box>
      )}
    </div>
  )
}
