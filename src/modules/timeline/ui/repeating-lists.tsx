"use client"

import type { ReactNode } from "react"
import { openEntryWith } from "@/client/stores/entry"
import { useAnswer } from "@/client/use-answer"
import { Amount } from "@/components/patterns/amount"
import { Box } from "@/components/patterns/box"
import { ListRow, RowDay } from "@/components/patterns/list-row"
import { RowsLoading } from "@/components/patterns/rows-loading"
import { Section } from "@/components/patterns/section"
import { ShowMore } from "@/components/patterns/show-more"
import { TryAgain } from "@/components/patterns/try-again"
import { useSheet } from "@/components/patterns/use-sheet"
import { dateText } from "@/components/text/day"
import { Button } from "@/components/ui/button"
import { billsToPay, draftToPay } from "@/modules/entry/domain"
import type { MoneyLists } from "@/modules/money/domain"
import { useLists } from "@/modules/money/ui"
import type { DateKey } from "@/shared/date"
import { newId } from "@/shared/id"
import {
  type MoneySnapshot,
  monthlyTotal,
  type Repeating,
  repeatingIn,
  repeatOf,
  timelineContracts,
  usesIn,
} from "../domain"
import { repeatName } from "./how-often"
import type { ItemAbout } from "./item-sheet"
import { ItemSheet } from "./later"
import type { NewKind } from "./item-draft"
import { timesText, waitsText } from "./words"

const most = 5

/** Everything that comes again or lies ahead: bills of cards, bills, subscriptions and income. */
export function BillsAndSubscriptions() {
  const lists = useLists()
  const figures = useAnswer(timelineContracts.moneySnapshot, {})
  const failed = [lists, figures].find((answer) => answer.is === "failed")
  if (failed?.is === "failed") {
    return (
      <Box>
        <TryAgain why={failed.why} onRetry={failed.retry} />
      </Box>
    )
  }
  if (lists.is !== "there" || figures.is !== "there") return <RowsLoading />
  return <Lists lists={lists.data} snapshot={figures.data} />
}

interface ListsProps {
  lists: MoneyLists
  snapshot: MoneySnapshot
}

function Lists({ lists, snapshot }: ListsProps) {
  const sheet = useSheet<ItemAbout>()
  const { today } = snapshot
  const all = repeatingIn(snapshot)
  const of = (...labels: Repeating["item"]["label"][]) =>
    all.filter(({ item }) => labels.includes(item.label))
  const rows = (some: readonly Repeating[]) => <Rows all={some} today={today} onOpen={sheet.show} />
  const add = (kind: NewKind, label: string) => (
    <Button
      variant="secondary"
      size="pill"
      onClick={() => {
        sheet.show(kind)
      }}
    >
      {label}
    </Button>
  )
  const [subscriptions, moves] = [of("subscription"), of("move")]
  return (
    <>
      <CardBills lists={lists} snapshot={snapshot} />
      <Section title="Bills" action={add("bill", "Add bill")}>
        <List rows={rows(of("bill"))} isEmpty={of("bill").length === 0}>
          Rent, electricity, insurance: money for what you add here is kept back before its day.
        </List>
      </Section>
      <Section title="Subscriptions" action={add("subscription", "Add subscription")}>
        <List
          rows={
            <>
              {rows(subscriptions)}
              <ListRow
                title="Together"
                note="Yearly prices count as one twelfth"
                value={
                  <>
                    <Amount value={monthlyTotal(subscriptions)} /> a month
                  </>
                }
              />
            </>
          }
          isEmpty={subscriptions.length === 0}
        >
          Films, music, storage: see what they cost together, and which ones you use.
        </List>
      </Section>
      <Section title="Salary and other income" action={add("income", "Add income")}>
        <List rows={rows(of("income"))} isEmpty={of("income").length === 0}>
          Add your salary, and safe to spend lasts until the day it comes.
        </List>
      </Section>
      {moves.length > 0 && (
        <Section title="Transfers">
          <Box>{rows(moves)}</Box>
        </Section>
      )}
      <ItemSheet sheet={sheet} />
    </>
  )
}

const List = ({
  rows,
  isEmpty,
  children,
}: {
  rows: ReactNode
  isEmpty: boolean
  /** What it is good for, while there is nothing in it. */
  children: string
}) => <Box>{isEmpty ? <p className="py-3 text-sm text-muted-foreground">{children}</p> : rows}</Box>

interface RowsProps {
  all: readonly Repeating[]
  today: DateKey
  onOpen: (one: Repeating) => void
}

/** What goes on, the next date first. */
function Rows({ all, today, onOpen }: RowsProps) {
  return (
    <ShowMore items={all.map((one) => ({ id: one.item.seriesId, one }))} first={most}>
      {({ one }) => (
        <ListRow
          lead={<RowDay date={one.next.due} />}
          title={one.next.item.name}
          note={noteOf(one, today)}
          value={
            <Amount
              value={one.next.item.amount}
              tone={one.next.item.entryKind === "in" ? "in" : "plain"}
            />
          }
          onPress={() => {
            onOpen(one)
          }}
        />
      )}
    </ShowMore>
  )
}

function noteOf(one: Repeating, today: DateKey): string {
  const { item, details, next } = one
  if (next.waits) return waitsText(one)
  const repeat = repeatOf(item.rule)
  const { count } = usesIn(details.uses, today)
  const isFree = item.trialEnds !== null && item.trialEnds > today
  return [
    isFree ? "Free until then" : repeat === null ? "Once" : repeatName(repeat),
    ...(details.tracksUse && count > 0 ? [`used ${timesText(count)} this week`] : []),
    ...(item.isMainIncome ? ["main income"] : []),
  ].join(", ")
}

/** The bills of cards that are out, each a tap away from being paid. */
function CardBills({ lists, snapshot }: ListsProps) {
  const { today } = snapshot
  const bills = billsToPay(snapshot)
  if (bills.length === 0) return null
  return (
    <Section title="Card bills">
      <Box>
        {bills.map((bill) => {
          const { cardId, name, statementDate, dueDate, left, after } = bill
          const isLate = dueDate < today
          return (
            <ListRow
              key={`${cardId} ${statementDate}`}
              lead={<RowDay date={dueDate} />}
              title={name}
              note={
                after !== null
                  ? `The bill due ${dateText(after, today)} is paid first`
                  : isLate
                    ? "Waits until you pay it"
                    : `Bill of ${dateText(statementDate, today)}`
              }
              value={<Amount value={left} />}
              // What is paid to a card lowers its oldest bill, so only that one can be paid.
              {...(after === null && {
                onPress: () => {
                  openEntryWith(draftToPay(bill, { id: newId(), today, lists }))
                },
              })}
            />
          )
        })}
      </Box>
    </Section>
  )
}
