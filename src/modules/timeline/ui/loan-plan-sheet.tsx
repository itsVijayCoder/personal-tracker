"use client"

import { useState } from "react"
import { useAnswerOfToday, useKept } from "@/client/use-answer"
import { useChange } from "@/client/use-change"
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet"
import { SheetForm } from "@/components/patterns/sheet-form"
import type { Sheet } from "@/components/patterns/use-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import { dateText } from "@/components/text/day"
import { moneyContracts, type SaveLoanPlanInput } from "@/modules/money/domain"
import { AskingGoals, HeldWords, saveWords, useHeld, WhileRead } from "@/modules/money/ui"
import type { Paise } from "@/shared/money"
import {
  debtOf,
  isKnown,
  type LoanPlan,
  type MoneySnapshot,
  planFor,
  raised,
  safeToSpend,
  countedIn,
  timelineContracts,
} from "../domain"

interface LoanPlanSheetProps {
  /** About what is extra each month. */
  sheet: Sheet<Paise>
  onStored: () => void
}

/** "Make this my plan": which loan it goes to, from when, and what that leaves to spend. */
export function LoanPlanSheet({ sheet, onStored }: LoanPlanSheetProps) {
  const { about: extra, times, open, onOpenChange } = sheet
  const figures = useAnswerOfToday(timelineContracts.home, {})
  const home = useKept(figures, open)
  return (
    <ResponsiveSheet open={open} onOpenChange={onOpenChange} title="Make this my plan">
      <WhileRead answers={[figures]}>
        {home !== undefined && extra !== undefined && (
          <PlanForm
            key={times}
            {...{ extra, open }}
            snapshot={home.snapshot}
            onDone={() => {
              onStored()
              onOpenChange(false)
            }}
          />
        )}
      </WhileRead>
      <AskingGoals isOpen={open} />
    </ResponsiveSheet>
  )
}

interface PlanFormProps {
  extra: Paise
  snapshot: MoneySnapshot
  open: boolean
  onDone: () => void
}

function PlanForm({ extra, snapshot, open, onDone }: PlanFormProps) {
  const write = useWriteAmount()
  const now = planFor(debtOf(snapshot), extra)
  const [sent, setSent] = useState<LoanPlan | null>(null)
  const nameOf = (id: string) =>
    snapshot.accounts.find(({ account }) => account.id === id)?.account.name ?? "The loan"
  const { mutate } = useChange(moneyContracts.saveLoanPlan, {
    // Every figure that it changes is read again with the answer.
    update: () => undefined,
    message: (_, input) =>
      `${nameOf(input.loanId)} gets ${write(input.now)} a month from its next payment on`,
  })
  const held = useHeld<SaveLoanPlanInput>({ mutate, open, onStored: onDone })
  // Without an answer it may be stored by now, and what was sent is still what is asked about.
  const plan = held.isHeld ? sent : now
  if (plan === null)
    return (
      <p role="status" className="py-3">
        No loan is paid each month any more.
      </p>
    )
  const { loan, was, from, payerId } = plan
  return (
    <SheetForm
      save={saveWords(held, "Make this my plan")}
      isHeld={held.isHeld}
      onSave={() => {
        if (held.isHeld) {
          held.sendAgain()
          return
        }
        setSent(plan)
        held.send({ loanId: loan.id, was, now: plan.now, payerId, from })
      }}
    >
      <div className="grid gap-2">
        <p>
          {loan.name} gets {write(plan.now)} each month instead of {write(was)}, from{" "}
          {dateText(from, snapshot.today)} on.
        </p>
        <p className="text-sm text-muted-foreground">{whyThis(plan, snapshot)}</p>
        {!held.isHeld && <WhatIsLeft {...{ plan, snapshot }} />}
      </div>
      <HeldWords held={held} />
    </SheetForm>
  )
}

/** Why the money goes to this loan and not to another one. */
function whyThis({ loan }: LoanPlan, snapshot: MoneySnapshot): string {
  const others = debtOf(snapshot).loans.filter(
    ({ id, state }) => id !== loan.id && state !== null && state.owed > 0,
  )
  if (others.length === 0) return "It is the loan that you pay each month."
  const rate = (one: LoanPlan["loan"]) => one.state?.terms.rateBps ?? 0
  return others.some((one) => rate(one) === rate(loan))
    ? "No loan costs more, and of those that cost the same it has the least left."
    : "It has the highest rate, so more money saves the most there."
}

/** What the plan does to safe to spend, before anything is stored. */
function WhatIsLeft({ plan, snapshot }: { plan: LoanPlan; snapshot: MoneySnapshot }) {
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  const payer = snapshot.accounts.find(({ account }) => account.id === plan.payerId)?.account
  if (payer === undefined) return null
  if (!isKnown(snapshot)) return <p>{payer.name} pays it.</p>
  const [now, then] = [
    safeToSpend(snapshot),
    safeToSpend(raised(snapshot, { loanId: plan.loan.id, amount: plan.now })),
  ]
  const text =
    now.raw === then.raw
      ? countedIn(snapshot)(payer.id)
        ? "Until your next payday that changes nothing you can spend."
        : "It is not counted in safe to spend, so that stays the same."
      : hidden
        ? "Safe to spend is another amount then."
        : then.raw < 0
          ? `You would then be ${write(0 - then.raw)} short of your cushion and bills.`
          : now.raw < 0
            ? `You would then no longer be ${write(0 - now.raw)} short of your cushion and bills, and safe to spend is ${write(then.amount)}.`
            : `Safe to spend is ${write(then.amount)} then, not ${write(now.amount)}.`
  return (
    <p>
      {payer.name} pays it. {text}
    </p>
  )
}
