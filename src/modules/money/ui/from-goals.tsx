"use client"

import { useState } from "react"
import { useAskedGoals } from "@/client/stores/asked-goals"
import { AmountInput } from "@/components/patterns/amount-input"
import { ChipRow } from "@/components/patterns/chip-row"
import { FormField } from "@/components/patterns/form-field"
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet"
import { SheetForm } from "@/components/patterns/sheet-form"
import type { Sheet } from "@/components/patterns/use-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import { type Paise, readAmount } from "@/shared/money"
import { answers, type FromGoal, type GoalsQuestion } from "../domain"

const titleOf = ({ goals: [only, ...others] }: GoalsQuestion) =>
  only !== undefined && others.length === 0
    ? `This comes out of ${only.name}`
    : "Which goal did it come from?"

interface FromGoalsProps {
  question: GoalsQuestion
  /** The answer is on its way. */
  isSent?: boolean
  onAnswer: (from: readonly FromGoal[]) => void
}

/** Splits what is not there any more among the goals. The only one there is takes all of it. */
function FromGoals({ question, isSent = false, onAnswer }: FromGoalsProps) {
  const { over, goals } = question
  /** The goal that all of it comes from, until something is typed there. */
  const [whole, setWhole] = useState(goals.length === 1 ? (goals[0]?.id ?? null) : null)
  const [typed, setTyped] = useState<Partial<Record<string, string>>>({})
  const [tried, setTried] = useState(false)
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  const takenFrom = (id: string): Paise => {
    const text = typed[id]
    if (text === undefined) return id === whole ? over : 0
    return text.trim() === "" ? 0 : (readAmount(text) ?? Number.NaN)
  }
  const from = goals.map(({ id }) => ({ goalId: id, amount: takenFrom(id) }))
  const given = from.filter(({ amount }) => amount !== 0)
  const left = over - from.reduce((sum, { amount }) => sum + amount, 0)
  const enough = goals.filter(({ holds }) => holds >= over)
  return (
    <SheetForm
      save={isSent ? "Saving…" : "Save"}
      isHeld={isSent}
      onSave={() => {
        setTried(true)
        if (!isSent && answers(question, given)) onAnswer(given)
      }}
    >
      {goals.length > 1 && enough.length > 0 && (
        <ChipRow
          label="All of it from"
          first={<span className="text-sm text-muted-foreground">All from</span>}
          chips={enough.map(({ id, name }) => ({ id, name }))}
          value={Object.keys(typed).length === 0 ? whole : null}
          onPress={(id) => {
            setWhole(id)
            setTyped({})
          }}
        />
      )}
      {goals.map(({ id, name, holds }) => {
        const amount = takenFrom(id)
        const problem = Number.isNaN(amount)
          ? "Enter an amount, or leave it empty."
          : amount > holds
            ? "That is more than it holds."
            : undefined
        return (
          <FormField
            key={id}
            label={`From ${name}`}
            note={`It holds ${write(holds)}`}
            {...(tried && problem !== undefined && { error: problem })}
          >
            <AmountInput
              typed={typed[id]}
              stored={id === whole ? over : null}
              onType={(text) => {
                setTyped((before) => ({ ...before, [id]: text }))
              }}
            />
          </FormField>
        )
      })}
      <p
        role="status"
        className={
          tried && left !== 0
            ? "min-h-5 text-sm font-semibold text-destructive"
            : "min-h-5 text-sm text-muted-foreground"
        }
      >
        {Number.isNaN(left)
          ? ""
          : left === 0
            ? "That is all of it."
            : hidden
              ? left > 0
                ? "That is not all of it yet."
                : "That is too much."
              : left > 0
                ? `${write(left)} still to take out`
                : `${write(-left)} too much`}
      </p>
    </SheetForm>
  )
}

/** Asked while a change waits. Closed without an answer, that is not stored. */
export function AskedGoals({ isHere }: { isHere: boolean }) {
  const { question, isOpen, isSent, times, answer } = useAskedGoals()
  const write = useWriteAmount()
  if (question === null) return null
  return (
    <ResponsiveSheet
      open={isOpen && isHere}
      onOpenChange={() => {
        // What was sent may be stored by now, so there is nothing left to take back.
        if (!isSent) answer(null)
      }}
      title={titleOf(question)}
      description={`Your goals would hold ${write(question.over)} more than you have set aside.`}
    >
      <FromGoals key={times} {...{ question, isSent }} onAnswer={answer} />
    </ResponsiveSheet>
  )
}

interface OverSheetProps {
  sheet: Sheet<GoalsQuestion>
  /** Gets the question as it was asked, whatever has changed since. */
  onAnswer: (question: GoalsQuestion, from: readonly FromGoal[]) => void
}

/** Asked from Plan, when nobody was there as the money went. */
export function OverSheet({ sheet, onAnswer }: OverSheetProps) {
  const { about: question, times, open, onOpenChange } = sheet
  const write = useWriteAmount()
  if (question === undefined) return null
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title={titleOf(question)}
      description={`Your goals hold ${write(question.over)} more than you have set aside.`}
    >
      <FromGoals
        key={times}
        question={question}
        onAnswer={(from) => {
          onAnswer(question, from)
          onOpenChange(false)
        }}
      />
    </ResponsiveSheet>
  )
}
