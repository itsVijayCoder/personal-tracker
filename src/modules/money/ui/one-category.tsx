"use client"

import { useSearchParams } from "next/navigation"
import { useState } from "react"
import { useAnswerOfToday } from "@/client/use-answer"
import { Amount } from "@/components/patterns/amount"
import { Box } from "@/components/patterns/box"
import { Icon } from "@/components/patterns/icon"
import { ListRow } from "@/components/patterns/list-row"
import { Meter } from "@/components/patterns/meter"
import { MonthBars } from "@/components/patterns/month-bars"
import { RowsLoading } from "@/components/patterns/rows-loading"
import { Section } from "@/components/patterns/section"
import { SkyFigure } from "@/components/patterns/sky-figure"
import { TryAgain } from "@/components/patterns/try-again"
import { useSheet } from "@/components/patterns/use-sheet"
import { monthText, shortMonthText } from "@/components/text/day"
import { Button } from "@/components/ui/button"
import { dateKey } from "@/shared/date"
import {
  budgetTone,
  type CategoryMonth,
  type CategoryView,
  type ListedCategory,
  moneyContracts,
  type MoneyLists,
  smallerOf,
} from "../domain"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { asAdded } from "./as-added"
import { useBudgetWords } from "./budget-words"
import { EntryRows } from "./entry-rows"
import { CategorySheet } from "./later"

interface OneCategoryProps {
  /** A main one. */
  category: ListedCategory
  lists: MoneyLists
}

/** Everything about one category below its name. The address says which month it opens on. */
export function OneCategory({ category, lists }: OneCategoryProps) {
  const { id } = category
  const month = dateKey.safeParse(useSearchParams().get("month")).data
  const answer = useAnswerOfToday(moneyContracts.category, { id, ...(month && { month }) })
  const [picked, setPicked] = useState(month)
  if (answer.is === "loading") return <RowsLoading />
  if (answer.is === "failed") {
    return (
      <Box>
        <TryAgain why={answer.why} onRetry={answer.retry} />
      </Box>
    )
  }
  const { months } = answer.data
  const chosen = months.find(({ start }) => start === picked) ?? months.at(-1)
  if (chosen === undefined) return null
  return <Month view={answer.data} onChoose={setPicked} {...{ category, lists, chosen }} />
}

interface MonthProps extends OneCategoryProps {
  view: CategoryView
  chosen: CategoryMonth
  onChoose: (start: CategoryMonth["start"]) => void
}

function Month({
  view: { today, trackingSince, months },
  category,
  lists,
  chosen,
  onChoose,
}: MonthProps) {
  const { id, name } = category
  // That of a hidden one counts nowhere.
  const budget = category.hidden ? null : category.budget
  const write = useWriteAmount()
  const words = useBudgetWords()
  const sheet = useSheet<ListedCategory | ListedCategory["kind"]>()
  const { start, end, amount, entries } = chosen
  const isNow = end >= today
  /** Only of this month, as nobody knows what the budget of an older one was. */
  const against =
    isNow && budget !== null && amount !== null
      ? { budget, amount, tone: budgetTone(budget, amount, chosen.largestBill) }
      : null
  const when = isNow ? "this month" : `in ${monthText(chosen.name, today)}`
  return (
    <>
      <SkyFigure
        {...(amount !== null && { value: amount })}
        below={
          <span className="text-base font-normal text-muted-foreground">
            {amount === null ? `Not known ${when}` : when}
            {against !== null && `, ${words(against.budget, against.amount, against.tone)}`}
            {amount !== null && asAdded(chosen, trackingSince)}
          </span>
        }
      />
      {against !== null && (
        <div className="mt-3.5">
          <Meter
            label={`Of the budget for ${name}`}
            value={against.amount}
            max={against.budget}
            tone={against.tone}
          />
        </div>
      )}
      <div className="wide:grid wide:grid-cols-2 wide:gap-x-8.5">
        <div className="min-w-0">
          <Section title="Six months">
            <Box>
              <MonthBars
                title={`${name} over six months`}
                months={months.map((month) => ({
                  ...{ key: month.start, value: month.amount },
                  label: shortMonthText(month.name, today),
                  name: monthText(month.name, today),
                }))}
                value={start}
                guide={
                  budget === null ? undefined : { amount: budget, label: `Budget ${write(budget)}` }
                }
                onChange={(key) => {
                  onChoose(dateKey.parse(key))
                }}
              />
            </Box>
          </Section>
          <Button
            variant="secondary"
            size="wide"
            className="mt-3"
            onClick={() => {
              sheet.show(category)
            }}
          >
            <Icon name="settings" />
            Edit this category
          </Button>
          <Inside {...{ category, lists, chosen }} />
        </div>
        <div className="min-w-0">
          <Section title="Entries" action={String(entries)}>
            <Box>
              <EntryRows
                key={start}
                of={{ category: id, from: start, to: end }}
                {...{ lists }}
                first={6}
                total={entries}
                empty="Nothing in this month."
              />
            </Box>
          </Section>
        </div>
      </div>
      <CategorySheet sheet={sheet} />
    </>
  )
}

/** What its smaller ones came to, and what has none of them. They add up to the figure. */
function Inside({
  category: { id, name },
  lists,
  chosen,
}: OneCategoryProps & Pick<MonthProps, "chosen">) {
  if (smallerOf(lists.categories, id).length === 0) return null
  const parts = chosen.parts.filter(({ amount }) => amount !== 0)
  return (
    <Section title={`Inside ${name}`}>
      <Box>
        {parts.length === 0 && <p className="py-3 text-muted-foreground">Nothing in this month.</p>}
        {parts.map((part) => (
          <ListRow
            key={part.id}
            isSlim
            title={
              part.id === id
                ? "Everything else"
                : (lists.categories.find((one) => one.id === part.id)?.name ?? "Another one")
            }
            value={<Amount value={part.amount} />}
          />
        ))}
      </Box>
    </Section>
  )
}
