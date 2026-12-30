"use client"

import Link from "next/link"
import { AddButton } from "@/components/patterns/add-button"
import { Amount } from "@/components/patterns/amount"
import { Box } from "@/components/patterns/box"
import { ListRow, RowMark } from "@/components/patterns/list-row"
import { Section } from "@/components/patterns/section"
import { ShowMore } from "@/components/patterns/show-more"
import { useSheet } from "@/components/patterns/use-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import { Button, buttonVariants } from "@/components/ui/button"
import { type GoalsQuestion, isSetAside, type ListedGoal, type MoneyLists } from "../domain"
import { useGoalWords } from "./goal-words"
import { GoalFormSheet, GoalSheet, OverSheet } from "./later"
import { useTakeFromGoals } from "./use-goal-changes"
import { WithLists } from "./with-lists"

/** What is saved for, out of what is set aside. */
export function Goals() {
  const adding = useSheet<ListedGoal | null>()
  const one = useSheet<string>()
  return (
    <Section
      title="Saving for"
      action={
        <AddButton
          label="New goal"
          onPress={() => {
            adding.show(null)
          }}
        />
      }
    >
      <WithLists>{(lists) => <All lists={lists} onOpen={one.show} />}</WithLists>
      <GoalFormSheet sheet={adding} />
      {/* Beside the list, so that nothing typed is lost while the list cannot be read. */}
      <GoalSheet sheet={one} />
    </Section>
  )
}

function All({ lists, onOpen }: { lists: MoneyLists; onOpen: (id: string) => void }) {
  const { hidden } = usePreferences()
  const { goals, setAside, accounts } = lists
  const { free, over } = setAside
  const isUnsure = over > 0
  const words = useGoalWords(isUnsure)
  const sorted = [...goals.filter(({ ended }) => !ended), ...goals.filter(({ ended }) => ended)]
  const hasSavings = accounts.some((own) => !own.closed && isSetAside(own.behaviour))
  return (
    <Box>
      {isUnsure && <TooMuch lists={lists} />}
      {goals.length === 0 && (
        <p className="py-3 text-sm text-muted-foreground">Pick something to save for.</p>
      )}
      <ShowMore items={sorted}>
        {(goal) => {
          const { id, name, holds, target, ended } = goal
          const isKnown = !ended && !isUnsure
          return (
            <ListRow
              lead={<RowMark name="flag" />}
              title={name}
              {...(ended && { tone: "off" as const })}
              {...(isKnown && { used: { value: holds, max: target } })}
              note={words(goal)}
              {...(isKnown &&
                !hidden && { value: `${String(Math.floor((holds * 100) / target))}%` })}
              onPress={() => {
                onOpen(id)
              }}
            />
          )
        }}
      </ShowMore>
      {goals.length > 0 && free > 0 && (
        <ListRow isSlim tone="sum" title="In no goal yet" value={<Amount value={free} />} />
      )}
      {!hasSavings && <NoSavings />}
    </Box>
  )
}

const NoSavings = () => (
  <div className="py-3">
    <p className="text-sm text-muted-foreground">
      A goal is a part of your savings. Add the account that you save in first.
    </p>
    <Link
      href="/settings/accounts"
      className={buttonVariants({ variant: "secondary", className: "mt-3" })}
    >
      Add a savings account
    </Link>
  </div>
)

/** Money went while nobody could be asked. Until somebody says, no goal claims to have it. */
function TooMuch({ lists: { goals, setAside } }: { lists: MoneyLists }) {
  const sheet = useSheet<GoalsQuestion>()
  const write = useWriteAmount()
  const take = useTakeFromGoals()
  const { over } = setAside
  const holding = goals.filter(({ holds }) => holds > 0)
  return (
    <div role="alert" className="py-3">
      <p>Your goals hold {write(over)} more than you have set aside.</p>
      <Button
        className="mt-3"
        onClick={() => {
          sheet.show({ over, goals: holding.map(({ id, name, holds }) => ({ id, name, holds })) })
        }}
      >
        Say where it came from
      </Button>
      <OverSheet sheet={sheet} onAnswer={take} />
    </div>
  )
}
