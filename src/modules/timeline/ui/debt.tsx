"use client"

import { useState } from "react"
import { Amount } from "@/components/patterns/amount"
import { Box } from "@/components/patterns/box"
import { ListRow } from "@/components/patterns/list-row"
import { Section } from "@/components/patterns/section"
import { Slider } from "@/components/patterns/slider"
import { useSheet } from "@/components/patterns/use-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { usePreferences } from "@/components/preferences/preferences"
import { monthText } from "@/components/text/day"
import { Button } from "@/components/ui/button"
import { payoffTogether } from "@/modules/money/domain"
import { usePayoffWords } from "@/modules/money/ui"
import { type Paise, rupees } from "@/shared/money"
import { type Debt, debtOf, type MoneySnapshot, planFor } from "../domain"
import { LoanPlanSheet } from "./later"

const most = 20_000
const step = 1_000

/** What is owed on loans, and what paying more each month would do. Nothing while there is none. */
export function DebtOwed({ snapshot }: { snapshot: MoneySnapshot }) {
  const debt = debtOf(snapshot)
  const wordsOf = usePayoffWords(snapshot.today)
  if (debt.loans.length === 0) return null
  return (
    <Section
      title="Debt"
      action={
        <>
          <Amount value={debt.left} /> left
        </>
      }
    >
      <Box>
        {debt.states.length > 0 && <PayExtra {...{ debt, snapshot }} />}
        {debt.loans.flatMap((loan) => {
          const { text, needsYou } = wordsOf(loan)
          if (!needsYou) return []
          return [
            <ListRow
              key={loan.id}
              title={loan.name}
              note={text}
              value={<Amount value={loan.owed} />}
              href={`/money/account?id=${loan.id}`}
            />,
          ]
        })}
      </Box>
    </Section>
  )
}

interface PayExtraProps {
  debt: Debt
  snapshot: MoneySnapshot
}

/** The slider. It tries something out, and stores nothing. */
function PayExtra({ debt, snapshot: { today } }: PayExtraProps) {
  const write = useWriteAmount()
  const { hidden } = usePreferences()
  const [extra, setExtra] = useState(0)
  const plan = useSheet<Paise>()
  // How long it takes would say how much is owed.
  if (hidden)
    return (
      <p className="py-3 text-sm text-muted-foreground">
        Show amounts to see what paying more each month would do.
      </p>
    )
  const amount = rupees(extra)
  return (
    <div className="pt-3 pb-3.5">
      <p className="text-sm text-muted-foreground">
        Pay <b className="text-foreground">{write(amount)}</b> extra each month
      </p>
      <Slider
        label="Extra debt payment each month"
        value={extra}
        max={most}
        step={step}
        onChange={setExtra}
        valueText={write(amount)}
      />
      <p role="status" className="font-medium">
        {whatItDoes(debt, amount, { write, today })}
      </p>
      {planFor(debt, amount) !== null && (
        <Button
          variant="secondary"
          size="wide"
          className="mt-3"
          onClick={() => {
            plan.show(amount)
          }}
        >
          Make this my plan
        </Button>
      )}
      <LoanPlanSheet
        sheet={plan}
        onStored={() => {
          setExtra(0)
        }}
      />
    </div>
  )
}

const inMonths = (months: number) => `${months} ${months === 1 ? "month" : "months"}`

/** What the same sum each month comes to, against paying nothing extra. */
function whatItDoes(
  { states, unplanned }: Debt,
  extra: Paise,
  { write, today }: { write: (amount: Paise) => string; today: MoneySnapshot["today"] },
): string {
  const [now, then] = [payoffTogether(states, 0), payoffTogether(states, extra)]
  // One that nothing pays is owed for ever, whatever the others do.
  const free = unplanned.length === 0 ? "Debt-free" : "The others are gone"
  if (then.ends === "cleared") return `${free} with the payment of today.`
  if (then.ends !== "on") {
    const howLong = then.goesDown ? "take more than a hundred years" : "never clear"
    return `${extra === 0 ? "At these payments" : "Even with this"} your loans ${howLong}.`
  }
  const month = monthText(then.date.slice(0, 7), today)
  if (extra === 0) return `${free} in ${inMonths(then.months)}, in ${month}.`
  if (now.ends !== "on") {
    const isSlow = now.ends === "too-late" && now.goesDown
    const without = isSlow ? "in more than a hundred years" : "never"
    return `${free} in ${inMonths(then.months)}, in ${month}. Without it, ${without}.`
  }
  const sooner = now.months - then.months
  const saved = now.interest - then.interest
  const when =
    sooner > 0
      ? `${free} ${inMonths(sooner)} sooner, in ${month}.`
      : `${free} in ${month} either way.`
  return saved > 0 ? `${when} Saves ${write(saved)}.` : when
}
