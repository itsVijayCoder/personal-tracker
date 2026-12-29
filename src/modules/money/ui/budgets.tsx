"use client"

import { useAnswerOfToday } from "@/client/use-answer"
import { Amount } from "@/components/patterns/amount"
import { Box } from "@/components/patterns/box"
import { ListRow, RowMark } from "@/components/patterns/list-row"
import { Meter } from "@/components/patterns/meter"
import { RowsLoading } from "@/components/patterns/rows-loading"
import { Section } from "@/components/patterns/section"
import { SectionLink } from "@/components/patterns/section-link"
import { ShowMore } from "@/components/patterns/show-more"
import { TryAgain } from "@/components/patterns/try-again"
import { useSheet } from "@/components/patterns/use-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { monthText, plainDayText } from "@/components/text/day"
import { Button } from "@/components/ui/button"
import {
  budgetLines,
  type BudgetOffer,
  budgetsToOffer,
  budgetTone,
  isWholeMonth,
  moneyContracts,
  type MoneyLists,
  type MonthView,
} from "../domain"
import { useBudgetWarning, useBudgetWords } from "./budget-words"
import { MonthBudgetSheet, OfferSheet } from "./later"
import { WithLists } from "./with-lists"

/** The budget of this month and of each category, or what to start with while there are none. */
export function Budgets() {
  const month = useAnswerOfToday(moneyContracts.month, {})
  return (
    <Section
      title="Budgets"
      action={
        <SectionLink href="/settings/categories" label="Edit budgets of categories">
          Edit
        </SectionLink>
      }
    >
      {month.is === "loading" ? (
        <RowsLoading />
      ) : month.is === "failed" ? (
        <Box>
          <TryAgain why={month.why} onRetry={month.retry} />
        </Box>
      ) : (
        <WithLists>{(lists) => <OfMonth view={month.data} lists={lists} />}</WithLists>
      )}
    </Section>
  )
}

interface PartProps {
  view: MonthView
  lists: MoneyLists
}

function OfMonth({ view, lists }: PartProps) {
  const sheet = useSheet<null>()
  const { monthlyBudget } = lists
  const lines = budgetLines(lists.categories, view.totals.byCategory)
  const isWhole = isWholeMonth(view.month, view.trackingSince)
  const change = () => {
    sheet.show(null)
  }
  return (
    <>
      <Box>
        {monthlyBudget !== null ? (
          <Whole {...{ view, isWhole, change }} budget={monthlyBudget} />
        ) : (
          <>
            {lines.length === 0 && <Start {...{ view, lists }} />}
            <ListRow title="Monthly budget" value="Set one" onPress={change} />
          </>
        )}
        {lines.length > 0 && <Lines {...{ lines, isWhole }} />}
      </Box>
      <MonthBudgetSheet sheet={sheet} spent={view.totals.spending} isWhole={isWhole} />
    </>
  )
}

interface WholeProps {
  view: MonthView
  budget: number
  isWhole: boolean
  change: () => void
}

/** All that was spent this month against its budget. */
function Whole({ view, budget, isWhole, change }: WholeProps) {
  const write = useWriteAmount()
  const { today, month, trackingSince, totals } = view
  const tone = budgetTone(budget, totals.spending, 0)
  const warning = useBudgetWarning()(budget, totals.spending, { tone, isWhole })
  const when = isWhole ? "this month" : `since ${plainDayText(trackingSince ?? month.start, today)}`
  return (
    <div className="grid gap-1.5 pt-2.5 pb-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <p className="flex min-w-[min(9rem,100%)] flex-1 flex-wrap items-baseline gap-x-2">
          <Amount value={totals.spending} size="sum" />
          <span className="text-sm text-muted-foreground">
            of {write(budget)} {when}
          </span>
        </p>
        <Button variant="secondary" size="sm" aria-label="Change monthly budget" onClick={change}>
          Change
        </Button>
      </div>
      <Meter label="Of the monthly budget" value={totals.spending} max={budget} tone={tone} />
      {warning !== null && <p className="text-sm font-semibold">{warning}</p>}
    </div>
  )
}

interface LinesProps {
  lines: ReturnType<typeof budgetLines>
  isWhole: boolean
}

function Lines({ lines, isWhole }: LinesProps) {
  const words = useBudgetWords()
  return (
    <ShowMore items={lines.map((line) => ({ ...line, id: line.category.id }))}>
      {({ id, category, budget, spent, tone }) => (
        <ListRow
          href={`/money/category?id=${id}`}
          lead={<RowMark name={category.icon ?? "other"} />}
          title={category.name}
          used={{ value: spent, max: budget, tone }}
          note={words(budget, spent, { tone, isWhole })}
          value={<Amount value={spent} />}
        />
      )}
    </ShowMore>
  )
}

/** While there are none: budgets from the month before, once there was a full one. */
function Start({ view: { before }, lists }: PartProps) {
  return before === null ? <NoOffer /> : <FromMonth start={before} lists={lists} />
}

const NoOffer = () => (
  <p className="py-3 text-sm text-muted-foreground">
    A budget says what is left of a month. After your first full month there are some to start with
    here, from what you really spent.
  </p>
)

function FromMonth({
  start,
  lists,
}: {
  start: NonNullable<MonthView["before"]>
  lists: MoneyLists
}) {
  const last = useAnswerOfToday(moneyContracts.month, { start })
  const sheet = useSheet<BudgetOffer>()
  const write = useWriteAmount()
  if (last.is === "loading") return <RowsLoading />
  if (last.is === "failed") return <TryAgain why={last.why} onRetry={last.retry} />
  const { month, today, totals } = last.data
  const offer = budgetsToOffer(lists, last.data)
  const name = monthText(month.name, today)
  if (offer === null) return <NoOffer />
  return (
    <div className="py-3">
      <p>
        In {name} you spent {write(totals.spending)}. Start with budgets that fit what you really
        spend.
      </p>
      <Button
        variant="secondary"
        className="mt-3"
        onClick={() => {
          sheet.show(offer)
        }}
      >
        See what would fit
      </Button>
      <OfferSheet sheet={sheet} from={name} spent={totals.spending} />
    </div>
  )
}
