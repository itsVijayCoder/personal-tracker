"use client"

import type { ReactNode } from "react"
import { openEntryWith } from "@/client/stores/entry"
import { useAnswer } from "@/client/use-answer"
import { Amount } from "@/components/patterns/amount"
import { Box } from "@/components/patterns/box"
import { ListRow, RowDay } from "@/components/patterns/list-row"
import { RowsLoading } from "@/components/patterns/rows-loading"
import { Section } from "@/components/patterns/section"
import { TryAgain } from "@/components/patterns/try-again"
import { useSheet } from "@/components/patterns/use-sheet"
import { dateText } from "@/components/text/day"
import { Button } from "@/components/ui/button"
import { billsToPay, draftToPay } from "@/modules/entry/domain"
import { newId } from "@/shared/id"
import {
  type MoneySnapshot,
  monthlyTotal,
  type Repeating,
  repeatingIn,
  timelineContracts,
} from "../domain"
import type { ItemAbout } from "./item-sheet"
import { ItemSheet } from "./later"
import type { NewKind } from "./item-draft"
import { RepeatingRows } from "./repeating-rows"

/** Everything that comes again or lies ahead: bills of cards, bills, subscriptions and income. */
export function BillsAndSubscriptions() {
  const figures = useAnswer(timelineContracts.moneySnapshot, {})
  if (figures.is === "failed") {
    return (
      <Box>
        <TryAgain why={figures.why} onRetry={figures.retry} />
      </Box>
    )
  }
  return figures.is === "loading" ? <RowsLoading /> : <Lists snapshot={figures.data} />
}

interface SnapshotProps {
  snapshot: MoneySnapshot
}

function Lists({ snapshot }: SnapshotProps) {
  const sheet = useSheet<ItemAbout>()
  const { today } = snapshot
  const all = repeatingIn(snapshot)
  const of = (...labels: Repeating["item"]["label"][]) =>
    all.filter(({ item }) => labels.includes(item.label))
  const rows = (some: readonly Repeating[]) => (
    <RepeatingRows all={some} today={today} onOpen={sheet.show} />
  )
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
      <CardBills snapshot={snapshot} />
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

/** The bills of cards that are out, each a tap away from being paid. */
function CardBills({ snapshot }: SnapshotProps) {
  const { today } = snapshot
  const bills = billsToPay(snapshot)
  if (bills.length === 0) return null
  return (
    <Section title="Card bills">
      <Box>
        {bills.map((bill) => {
          const { cardId, name, statementDate, dueDate, left } = bill
          const isLate = dueDate < today
          return (
            <ListRow
              key={`${cardId} ${statementDate}`}
              lead={<RowDay date={dueDate} />}
              title={name}
              note={isLate ? "Waits until you pay it" : `Bill of ${dateText(statementDate, today)}`}
              value={<Amount value={left} />}
              onPress={() => {
                openEntryWith(draftToPay(bill, { id: newId(), today }))
              }}
            />
          )
        })}
      </Box>
    </Section>
  )
}
