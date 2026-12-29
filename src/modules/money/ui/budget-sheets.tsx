"use client"

import { useState } from "react"
import { Amount } from "@/components/patterns/amount"
import { AmountInput } from "@/components/patterns/amount-input"
import { FormField } from "@/components/patterns/form-field"
import { ListRow } from "@/components/patterns/list-row"
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet"
import { SheetForm } from "@/components/patterns/sheet-form"
import type { Sheet } from "@/components/patterns/use-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import { type Paise, readAmount } from "@/shared/money"
import { budgetAmount, type BudgetOffer, leftOfBudget } from "../domain"
import { useSaveBudget } from "./use-list-changes"
import { useListsOfForm } from "./use-lists"

/** A budget as it is typed. Undefined while it is as it was, and empty for none. */
export function readBudget(typed: string | undefined, stored: Paise | null) {
  const budget =
    typed === undefined ? stored : typed.trim() === "" ? null : (readAmount(typed) ?? Number.NaN)
  return { budget, problem: budgetAmount.safeParse(budget).error?.issues[0]?.message }
}

interface MonthBudgetSheetProps {
  sheet: Sheet<null>
  /** In this month so far. */
  spent: Paise
}

/** Sets, changes or takes away the budget for all of a month. */
export function MonthBudgetSheet({ sheet, spent }: MonthBudgetSheetProps) {
  const { times, open, onOpenChange } = sheet
  const lists = useListsOfForm()
  return (
    <ResponsiveSheet
      open={open && lists !== undefined}
      onOpenChange={onOpenChange}
      title="Monthly budget"
      description="For everything you spend, bills included."
    >
      {lists !== undefined && (
        <MonthBudgetForm
          key={times}
          now={lists.monthlyBudget}
          spent={spent}
          onDone={() => {
            onOpenChange(false)
          }}
        />
      )}
    </ResponsiveSheet>
  )
}

interface MonthBudgetFormProps {
  now: Paise | null
  spent: Paise
  onDone: () => void
}

function MonthBudgetForm({ now, spent, onDone }: MonthBudgetFormProps) {
  /** What was there when the form opened. Another device may change it meanwhile. */
  const [was] = useState(now)
  const [typed, setTyped] = useState<string>()
  const [tried, setTried] = useState(false)
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  const save = useSaveBudget()
  const { budget, problem } = readBudget(typed, was)
  const left = budget === null || problem !== undefined ? null : leftOfBudget(budget, spent)
  return (
    <SheetForm
      save="Save budget"
      onSave={() => {
        setTried(true)
        if (problem !== undefined) return
        if (budget !== was) save({ month: { was, now: budget }, categories: [] })
        onDone()
      }}
    >
      <FormField
        label="Amount"
        note={
          left === null
            ? "Leave it empty for no budget."
            : hidden
              ? "What is left of it is hidden."
              : `${write(Math.abs(left))} ${left < 0 ? "over" : "left"} this month`
        }
        {...(tried && problem !== undefined && { error: problem })}
      >
        <AmountInput typed={typed} stored={was} onType={setTyped} placeholder="No budget" />
      </FormField>
    </SheetForm>
  )
}

interface OfferSheetProps {
  sheet: Sheet<BudgetOffer>
  /** The month that they are made from, and all that was spent in it. */
  from: string
  spent: Paise
}

/** Budgets to start with, all of them seen before any is stored. */
export function OfferSheet({ sheet, from, spent: all }: OfferSheetProps) {
  const { about: offer, open, onOpenChange } = sheet
  const write = useWriteAmount()
  const save = useSaveBudget()
  const line = (title: string, spent: Paise, budget: Paise) => (
    <ListRow
      isSlim
      title={title}
      note={`${write(spent)} spent`}
      value={<Amount value={budget} />}
    />
  )
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title={`Budgets from ${from}`}
      description="What you spent, rounded up. You can change each of them later."
    >
      {offer !== undefined && (
        <SheetForm
          save="Use these budgets"
          onSave={() => {
            save({
              month: { was: null, now: offer.month },
              categories: offer.categories.map(({ category: { id }, budget }) => ({
                ...{ id, was: null, now: budget },
              })),
            })
            onOpenChange(false)
          }}
        >
          <ul className="divide-y divide-border">
            <li>{line("All of it", all, offer.month)}</li>
            {offer.categories.map(({ category: { id, name }, spent, budget }) => (
              <li key={id}>{line(name, spent, budget)}</li>
            ))}
          </ul>
        </SheetForm>
      )}
    </ResponsiveSheet>
  )
}
