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
  type CorrectGoalsInput,
  type GoalInput,
  goalInput,
  goalProblems,
  inOneYear,
  type ListedGoal,
  type MoneyLists,
  monthsToGoal,
  moreThanFree,
} from "../domain"
import { monthsText, useShortWords } from "./goal-words"
import { HeldWords, saveWords } from "./held-words"
import { WhileRead } from "./not-read"
import { useHoldInGoal, useSaveGoal } from "./use-goal-changes"
import { useHeld } from "./use-held"
import { useLists } from "./use-lists"

interface GoalFormSheetProps {
  /** About a goal that is there, or about nothing yet. */
  sheet: Sheet<ListedGoal | null>
}

/** Adds something to save for, or changes what it is. */
export function GoalFormSheet({ sheet }: GoalFormSheetProps) {
  const { about: goal, times, open, onOpenChange } = sheet
  const answer = useLists()
  const lists = useKept(answer, open)
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title={goal == null ? "New goal" : "Change goal"}
    >
      <WhileRead answers={[answer]}>
        {goal !== undefined && lists !== undefined && (
          <GoalForm
            key={times}
            {...{ goal, lists, open }}
            onDone={() => {
              onOpenChange(false)
            }}
          />
        )}
      </WhileRead>
    </ResponsiveSheet>
  )
}

/** Nothing in a field is no amount. What cannot be read is wrong. */
const amountIn = (typed: string, empty: Paise | null) =>
  typed.trim() === "" ? empty : (readAmount(typed) ?? Number.NaN)

interface GoalFormProps {
  goal: ListedGoal | null
  lists: MoneyLists
  open: boolean
  onDone: () => void
}

function GoalForm({ goal, lists, open, onDone }: GoalFormProps) {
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
  // What a new one begins with can be gone by then, and nobody wants to type all of it again.
  const held = useHeld<GoalInput>({ mutate: save, open, onStored: onDone })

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
  // Its field says it then.
  const hasProblem = Object.keys(problems).length > 0
  // While it waits, the lists show it as if it was stored.
  const errorOf = (field: keyof GoalInput) =>
    tried && !held.isHeld && problems[field] !== undefined ? { error: problems[field] } : {}

  // What it holds can have changed on another device since the sheet was opened.
  const { holds, short } = lists.goals.find((one) => one.id === goal?.id) ??
    goal ?? { holds: input.opening ?? 0, short: 0 }
  const isEach = each !== null && goalInput.shape.monthly.safeParse(each).success
  // While the goals hold more than there is, nobody knows what this one has.
  const isUnsure = goal !== null && over > 0
  const months =
    isTarget && isEach && !isUnsure && !Number.isNaN(holds)
      ? monthsToGoal({ target: input.target, monthly: each, holds, short })
      : null
  return (
    <SheetForm
      save={saveWords(held, "Save goal")}
      isHeld={held.isHeld}
      onSave={() => {
        if (held.isHeld) {
          held.sendAgain()
          return
        }
        setTried(true)
        held.forget()
        if (!read.success || hasProblem) return
        if (goal === null) {
          held.send(read.data)
          return
        }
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
            held.isHeld
              ? undefined
              : free > 0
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
      <HeldWords held={{ ...held, refusal: hasProblem ? null : held.refusal }} />
    </SheetForm>
  )
}

/** Puts savings that are in no goal into one, or takes some out again. No account changes. */
export function HoldsSheet({ sheet }: { sheet: Sheet<ListedGoal> }) {
  const { about, times, open, onOpenChange } = sheet
  const answer = useLists()
  const lists = useKept(answer, open)
  if (about === undefined) return null
  // As it is by now, so that it can be said again when it was changed on another device.
  const goal = lists?.goals.find(({ id }) => id === about.id) ?? about
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title={`What ${goal.name} holds`}
      description="Your accounts stay as they are. Only what the savings are for changes."
    >
      <WhileRead answers={[answer]}>
        {lists !== undefined && (
          <HoldsForm
            key={times}
            {...{ goal, open }}
            {...lists.setAside}
            onDone={() => {
              onOpenChange(false)
            }}
          />
        )}
      </WhileRead>
    </ResponsiveSheet>
  )
}

interface HoldsFormProps {
  goal: ListedGoal
  free: Paise
  over: Paise
  open: boolean
  onDone: () => void
}

function HoldsForm({ goal, free, over, open, onDone }: HoldsFormProps) {
  const { id: goalId, name, holds, short } = goal
  const [typed, setTyped] = useState<string>()
  const [tried, setTried] = useState(false)
  const write = useWriteAmount()
  const whyShort = useShortWords()(goal)
  const note = () => {
    if (whyShort !== null) {
      const upTo = free > 0 ? `, or up to ${write(free)} from what is in no goal` : ""
      return `${whyShort} Save ${write(0)} to start again from nothing${upTo}.`
    }
    if (free > 0) {
      return `${write(free)} of your savings is in no goal, so it can hold up to ${write(holds + free)}.`
    }
    return over > 0
      ? `Your goals hold ${write(over)} more than you have set aside.`
      : "All of your savings is in goals. Take some out of this one, and another can have it."
  }
  const held = useHeld<CorrectGoalsInput>({ mutate: useHoldInGoal(name), open, onStored: onDone })
  const now = typed === undefined ? holds : (amountIn(typed, 0) ?? 0)
  const problem = Number.isNaN(now)
    ? "Enter an amount."
    : now - holds > free
      ? moreThanFree
      : undefined
  return (
    <SheetForm
      save={saveWords(held, "Save")}
      isHeld={held.isHeld}
      onSave={() => {
        if (held.isHeld) {
          held.sendAgain()
          return
        }
        setTried(true)
        held.forget()
        if (problem !== undefined) return
        // Nothing is said by a hidden amount that is left alone. One in sight says what it holds now.
        const isSaid = typed !== undefined || whyShort !== null
        if (now === holds && (short === 0 || !isSaid)) onDone()
        else held.send({ goals: [{ id: newId(), goalId, was: holds - short, now }] })
      }}
    >
      <FormField
        label="It holds"
        note={held.isHeld ? undefined : note()}
        {...(tried && !held.isHeld && problem !== undefined && { error: problem })}
      >
        <AmountInput typed={typed} stored={holds} onType={setTyped} />
      </FormField>
      <HeldWords held={{ ...held, refusal: problem === undefined ? held.refusal : null }} />
    </SheetForm>
  )
}
