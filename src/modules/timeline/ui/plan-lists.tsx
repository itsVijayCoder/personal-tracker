"use client"

import { Box } from "@/components/patterns/box"
import { Icon } from "@/components/patterns/icon"
import { ListRow } from "@/components/patterns/list-row"
import { Section } from "@/components/patterns/section"
import { ShowMore } from "@/components/patterns/show-more"
import { useSheet } from "@/components/patterns/use-sheet"
import { Button } from "@/components/ui/button"
import { Budgets } from "@/modules/money/ui"
import {
  comingIn,
  type ComingRow,
  type MoneySnapshot,
  project,
  type Repeating,
  repeatingIn,
} from "../domain"
import { ComingLine } from "./coming-line"
import type { ItemAbout } from "./item-sheet"
import { ItemSheet } from "./later"
import { Subscriptions } from "./subscriptions"

/** Below the bar: what will go out, and what is paid for again and again. */
export function PlanLists({ snapshot }: { snapshot: MoneySnapshot }) {
  const sheet = useSheet<ItemAbout>()
  const all = repeatingIn(snapshot)
  return (
    <div className="wide:grid wide:grid-cols-2 wide:gap-x-8.5">
      <div className="min-w-0">
        <Section
          title="Coming up"
          action={
            <AddButton
              label="Add bill"
              onPress={() => {
                sheet.show("bill")
              }}
            />
          }
        >
          <Box>
            <ComingUp {...{ snapshot, all }} onOpen={sheet.show} />
          </Box>
        </Section>
        <div className="mt-3.5">
          <Box>
            <ListRow
              title="Everything that repeats"
              href="/money/bills"
              value={<Icon name="forward" className="size-4.5 text-muted-foreground" />}
            />
          </Box>
        </div>
        <Subscriptions
          all={all.filter(({ item }) => item.label === "subscription")}
          today={snapshot.today}
          first={3}
          onOpen={sheet.show}
          action={
            <AddButton
              label="Add"
              name="Add subscription"
              onPress={() => {
                sheet.show("subscription")
              }}
            />
          }
        />
        <Budgets />
      </div>
      <ItemSheet sheet={sheet} />
    </div>
  )
}

interface AddButtonProps {
  label: string
  /** What the words leave out, for a screen reader. It begins with them. */
  name?: string
  onPress: () => void
}

const AddButton = ({ label, name, onPress }: AddButtonProps) => (
  <Button
    variant="secondary"
    size="sm"
    {...(name !== undefined && { "aria-label": name })}
    onClick={onPress}
  >
    <Icon name="plus" />
    {label}
  </Button>
)

interface ComingUpProps {
  snapshot: MoneySnapshot
  all: readonly Repeating[]
  onOpen: (one: Repeating) => void
}

/** What goes out or moves in the next thirty days. What comes in is on Income. */
function ComingUp({ snapshot, all, onOpen }: ComingUpProps) {
  const rows = comingIn(project(snapshot), snapshot).filter(({ tone }) => tone !== "in")
  if (rows.length === 0)
    return (
      <p className="py-3 text-sm text-muted-foreground">
        Nothing planned in the next 30 days. Money for what you add here is kept back before its
        day.
      </p>
    )
  return (
    <ShowMore items={rows}>
      {(row) => <ComingLine row={row} {...wayOf(row, all, onOpen)} />}
    </ShowMore>
  )
}

/** Each row leads to where it is changed or paid. */
function wayOf(
  { leads }: ComingRow,
  all: ComingUpProps["all"],
  onOpen: ComingUpProps["onOpen"],
): { href: string } | { onPress: () => void } {
  if (leads.to === "bill-of") return { href: `/money/accounts?show=${leads.accountId}` }
  if (leads.to === "payment-of") return { href: `/money/account?id=${leads.accountId}` }
  const one = all.find(({ item }) => item.seriesId === leads.seriesId)
  if (one === undefined) return { href: "/money/bills" }
  return {
    onPress: () => {
      onOpen(one)
    },
  }
}
