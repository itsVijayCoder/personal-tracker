"use client"

import { openEntryWith } from "@/client/stores/entry"
import { useAnswer, useKept } from "@/client/use-answer"
import { ChipRow } from "@/components/patterns/chip-row"
import { Meter } from "@/components/patterns/meter"
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet"
import { SettingRow } from "@/components/patterns/setting-row"
import { TryAgain } from "@/components/patterns/try-again"
import { type Sheet, useSheet } from "@/components/patterns/use-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import { Button } from "@/components/ui/button"
import { draftForGoal, readyEntry } from "@/modules/entry/domain"
import { timelineContracts } from "@/modules/timeline/domain"
import { newId } from "@/shared/id"
import { formatAmount } from "@/shared/money"
import { isCounted, type ListedGoal, type MoneyLists } from "../domain"
import { GoalFormSheet, HoldsSheet } from "./goal-forms"
import { useGoalWords, useShortWords } from "./goal-words"
import { useEndGoal, useReopenGoal, useSaveTowards } from "./use-goal-changes"
import { WhileRead } from "./not-read"
import { useLists } from "./use-lists"

/** One goal by its id: how far it is, what to put by, and everything that can change about it. */
export function GoalSheet({ sheet }: { sheet: Sheet<string> }) {
  const { about: id, open, onOpenChange } = sheet
  const answer = useLists()
  const lists = useKept(answer, open)
  const goal = lists?.goals.find((one) => one.id === id)
  const write = useWriteAmount()
  if (lists === undefined) return null
  const isUnsure = lists.setAside.over > 0
  const isRead = answer.is === "there"
  return (
    <ResponsiveSheet
      // One that was deleted elsewhere has nothing to show.
      open={open && goal !== undefined}
      onOpenChange={onOpenChange}
      title={goal?.name ?? "Goal"}
      {...(isRead && {
        description:
          goal === undefined || goal.ended
            ? "It has ended. Its entries are kept."
            : `${isUnsure ? "At most " : ""}${write(goal.holds)} of ${write(goal.target)}`,
      })}
    >
      <WhileRead answers={[answer]}>
        {goal !== undefined && (
          <Goal
            {...{ goal, lists, isUnsure }}
            onDone={() => {
              onOpenChange(false)
            }}
          />
        )}
      </WhileRead>
    </ResponsiveSheet>
  )
}

interface GoalProps {
  goal: ListedGoal
  lists: MoneyLists
  isUnsure: boolean
  onDone: () => void
}

function Goal({ goal, lists, isUnsure, onDone }: GoalProps) {
  const { id, name, holds, target, version, used } = goal
  const words = useGoalWords(isUnsure)
  const whyShort = useShortWords()(goal)
  const end = useEndGoal(name)
  const reopen = useReopenGoal(name)
  const form = useSheet<ListedGoal | null>()
  const amount = useSheet<ListedGoal>()
  if (goal.ended)
    return (
      <Button
        size="wide"
        onClick={() => {
          reopen({ id, version })
          onDone()
        }}
      >
        Open it again
      </Button>
    )
  return (
    <div className="grid grid-cols-1 gap-4">
      {!isUnsure && (
        <div className="grid gap-1.5">
          <Meter label={`Saved for ${name}`} value={holds} max={target} />
          <p className="text-sm text-muted-foreground">{words(goal)}</p>
        </div>
      )}
      {whyShort !== null && (
        <p className="text-sm text-muted-foreground">
          {whyShort} What you put by next covers that first.
        </p>
      )}
      <AddTo {...{ goal, lists, onDone }} />
      <div className="divide-y divide-border">
        <SettingRow
          title="Change it"
          note="Name, how much, and how much a month"
          onPress={() => {
            form.show(goal)
          }}
        />
        <SettingRow
          title="Change what it holds"
          note="Without moving money"
          onPress={() => {
            amount.show(goal)
          }}
        />
      </div>
      <Button
        variant="destructive"
        size="wide"
        onClick={() => {
          end({ id, version })
          onDone()
        }}
      >
        {used ? "End it" : "Delete it"}
      </Button>
      <GoalFormSheet sheet={form} />
      <HoldsSheet sheet={amount} />
    </div>
  )
}

const usual = [500_00, 1_000_00, 2_000_00]

/** Moves money into the savings for this goal, in one tap where nothing has to be asked. */
function AddTo({ goal, lists, onDone }: Pick<GoalProps, "goal" | "lists" | "onDone">) {
  const { id: goalId, name, monthly } = goal
  const { hidden, sign, grouping } = usePreferences()
  const figures = useAnswer(timelineContracts.moneySnapshot, {})
  const snapshot = useKept(figures)
  const save = useSaveTowards(name)
  if (snapshot === undefined) {
    return figures.is === "failed" ? <TryAgain why={figures.why} onRetry={figures.retry} /> : null
  }
  const known = { lists, snapshot }
  const draft = (amount: number | null) => draftForGoal(goalId, amount, known, newId())
  const example = draft(null)
  const accountOf = (id: string | null | undefined) => lists.accounts.find((one) => one.id === id)
  if (example === null)
    return (
      <p className="text-sm text-muted-foreground">
        Add the account that you save in, and one to save from. Then you can put money by here.
      </p>
    )
  const from = accountOf(example.accountId)
  // While amounts are hidden there is none anywhere, not even one that everybody is offered.
  const amounts = new Set(hidden ? [] : [...usual, ...(monthly === null ? [] : [monthly])])
  const add = (amount: number | null) => {
    const filled = draft(amount)
    if (filled === null) return
    const entry = readyEntry(filled, known)
    onDone()
    if (entry === null) openEntryWith(filled)
    else save(entry)
  }
  return (
    <div>
      <p className="font-semibold">
        Add from {from?.name} to {accountOf(example.toAccountId)?.name}
      </p>
      <ChipRow
        label="Amounts to add"
        chips={[
          ...Array.from(amounts, (amount) => ({
            id: String(amount),
            name: formatAmount(amount, { sign, grouping }),
          })),
          { id: "other", name: "Another amount" },
        ]}
        onPress={(chosen) => {
          add(chosen === "other" ? null : Number(chosen))
        }}
      />
      <p className="mt-1 text-sm text-muted-foreground">
        {from !== undefined && isCounted(from)
          ? "Money you save leaves safe to spend straight away."
          : "Safe to spend stays the same."}
      </p>
    </div>
  )
}
