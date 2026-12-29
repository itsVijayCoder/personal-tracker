"use client"

import { useState } from "react"
import { useKept } from "@/client/use-answer"
import { AmountInput } from "@/components/patterns/amount-input"
import { FormField } from "@/components/patterns/form-field"
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet"
import { SheetForm } from "@/components/patterns/sheet-form"
import type { Sheet } from "@/components/patterns/use-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import { Input } from "@/components/ui/input"
import { newId } from "@/shared/id"
import { type Paise, readAmount } from "@/shared/money"
import {
  type GoalInput,
  goalInput,
  goalProblems,
  inOneYear,
  type ListedGoal,
  type MoneyLists,
  monthsToGoal,
  moreThanFree,
} from "../domain"
import { monthsText } from "./goal-words"
import { NotRead } from "./not-read"
import { useHoldInGoal, useSaveGoal } from "./use-goal-changes"
import { useLists, useListsOfForm } from "./use-lists"

interface GoalFormSheetProps {
  /** About a goal that is there, or about nothing yet. */
  sheet: Sheet<ListedGoal | null>
}

/** Adds something to save for, or changes what it is. */
export function GoalFormSheet({ sheet }: GoalFormSheetProps) {
  const { about: goal, times, open, onOpenChange } = sheet
  const answer = useLists()
  const lists = useKept(answer)
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title={goal == null ? "New goal" : "Change goal"}
    >
      {answer.is !== "there" && <NotRead answers={[answer]} />}
      {goal !== undefined && lists !== undefined && (
        // Out of sight it keeps what is typed, and what is free is not shown as if it was right.
        <div hidden={answer.is !== "there"}>
          <GoalForm
            key={times}
            {...{ goal, lists }}
            onDone={() => {
              onOpenChange(false)
            }}
          />
        </div>
      )}
    </ResponsiveSheet>
  )
}

/** Nothing in a field is no amount. What cannot be read is wrong. */
const amountIn = (typed: string, empty: Paise | null) =>
  typed.trim() === "" ? empty : (readAmount(typed) ?? Number.NaN)

interface GoalFormProps {
  goal: ListedGoal | null
  lists: MoneyLists
  onDone: () => void
}

function GoalForm({ goal, lists, onDone }: GoalFormProps) {
  const [id] = useState(() => goal?.id ?? newId())
  const [name, setName] = useState(goal?.name ?? "")
  // An amount is undefined while it is as it was.
  const [target, setTarget] = useState<string>()
  const [monthly, setMonthly] = useState<string>()
  const [opening, setOpening] = useState<string>()
  const [tried, setTried] = useState(false)
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  const save = useSaveGoal()

  const wanted = target === undefined ? (goal?.target ?? Number.NaN) : amountIn(target, Number.NaN)
  const isTarget = goalInput.shape.target.safeParse(wanted).success
  // Until somebody types one, a new goal takes a year.
  const suggested = goal === null ? (isTarget ? inOneYear(wanted ?? 0) : null) : goal.monthly
  const each = monthly === undefined ? suggested : amountIn(monthly, null)
  const { free, over } = lists.setAside
  const input = {
    ...{ id, version: goal?.version ?? 0, name, target: wanted ?? Number.NaN, monthly: each },
    ...(goal === null && { opening: amountIn(opening ?? "", 0) ?? 0 }),
  } satisfies GoalInput
  const read = goalInput.safeParse(input)
  const problems: Partial<Record<string, string>> = { ...goalProblems(input, lists) }
  for (const { path, message } of read.error?.issues ?? []) problems[String(path[0])] ??= message
  const errorOf = (field: keyof GoalInput) =>
    tried && problems[field] !== undefined ? { error: problems[field] } : {}

  const holds = goal?.holds ?? input.opening ?? 0
  const isEach = each !== null && goalInput.shape.monthly.safeParse(each).success
  // While the goals hold more than there is, nobody knows what this one has.
  const isUnsure = goal !== null && over > 0
  const months =
    isTarget && isEach && !isUnsure && !Number.isNaN(holds)
      ? monthsToGoal({ target: input.target, monthly: each }, holds)
      : null
  return (
    <SheetForm
      save="Save goal"
      onSave={() => {
        setTried(true)
        if (!read.success || Object.keys(problems).length > 0) return
        save(read.data)
        onDone()
      }}
    >
      <FormField label="Saving for" {...errorOf("name")}>
        <Input autoComplete="off" placeholder="New phone" value={name} onValueChange={setName} />
      </FormField>
      <FormField label="How much" {...errorOf("target")}>
        <AmountInput typed={target} stored={goal?.target ?? null} onType={setTarget} />
      </FormField>
      {/* What was typed stays in sight, also when all of it has gone into another goal since. */}
      {goal === null && (free > 0 || opening !== undefined) && (
        <FormField
          label="Saved for it already"
          note={
            free > 0
              ? `${write(free)} of your savings is in no goal.`
              : "Nothing is free in your savings now."
          }
          {...errorOf("opening")}
        >
          <AmountInput typed={opening} onType={setOpening} />
        </FormField>
      )}
      <FormField
        label="Each month"
        note={
          months === null || months === 0 || hidden
            ? "A plan for yourself. It moves no money."
            : `${write(each ?? 0)} a month gets there in ${months === 12 ? "a year" : monthsText(months)}.`
        }
        {...errorOf("monthly")}
      >
        <AmountInput
          typed={monthly}
          stored={suggested}
          onType={setMonthly}
          placeholder="When I can"
        />
      </FormField>
    </SheetForm>
  )
}

/** Puts savings that are in no goal into one, or takes some out again. No account changes. */
export function HoldsSheet({ sheet }: { sheet: Sheet<ListedGoal> }) {
  const { about: goal, times, open, onOpenChange } = sheet
  const lists = useListsOfForm()
  if (goal === undefined || lists === undefined) return null
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title={`What ${goal.name} holds`}
      description="Your accounts stay as they are. Only what the savings are for changes."
    >
      <HoldsForm
        key={times}
        goal={goal}
        {...lists.setAside}
        onDone={() => {
          onOpenChange(false)
        }}
      />
    </ResponsiveSheet>
  )
}

interface HoldsFormProps {
  /** As it was when the form opened. The server says no when that has changed. */
  goal: ListedGoal
  free: Paise
  over: Paise
  onDone: () => void
}

function HoldsForm({ goal: { id, name, holds: was }, free, over, onDone }: HoldsFormProps) {
  const [typed, setTyped] = useState<string>()
  const [tried, setTried] = useState(false)
  const write = useWriteAmount()
  const hold = useHoldInGoal(name)
  const now = typed === undefined ? was : (amountIn(typed, 0) ?? 0)
  const problem = Number.isNaN(now)
    ? "Enter an amount."
    : now - was > free
      ? moreThanFree
      : undefined
  return (
    <SheetForm
      save="Save"
      onSave={() => {
        setTried(true)
        if (problem !== undefined) return
        if (now !== was) hold({ goals: [{ goalId: id, was, now }] })
        onDone()
      }}
    >
      <FormField
        label="It holds"
        note={
          free > 0
            ? `${write(free)} of your savings is in no goal, so it can hold up to ${write(was + free)}.`
            : over > 0
              ? `Your goals hold ${write(over)} more than you have set aside.`
              : "All of your savings is in goals. Take some out of this one, and another can have it."
        }
        {...(tried && problem !== undefined && { error: problem })}
      >
        <AmountInput typed={typed} stored={was} onType={setTyped} />
      </FormField>
    </SheetForm>
  )
}
