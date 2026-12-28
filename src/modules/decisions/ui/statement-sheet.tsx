"use client"

import { useState } from "react"
import { useAnswer } from "@/client/use-answer"
import { AmountInput } from "@/components/patterns/amount-input"
import { CheckRow } from "@/components/patterns/check-row"
import { FormField } from "@/components/patterns/form-field"
import { ResponsiveSheet } from "@/components/patterns/responsive-sheet"
import { RowsLoading } from "@/components/patterns/rows-loading"
import { SheetForm } from "@/components/patterns/sheet-form"
import { TryAgain } from "@/components/patterns/try-again"
import type { Sheet } from "@/components/patterns/use-sheet"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { dateText, shortDayText } from "@/components/text/day"
import { moneyContracts } from "@/modules/money/domain"
import type { DateKey } from "@/shared/date"
import { readAmount } from "@/shared/money"
import { type Act, act, type Opening } from "../domain"

export interface AboutStatement extends Extract<Opening, { sheet: "statement" }> {
  /** Of the card on Home. */
  key: string
  /** Of the credit card. */
  name: string
}

interface StatementSheetProps {
  sheet: Sheet<AboutStatement>
  about: AboutStatement
  today: DateKey
  onSave: (key: string, act: Act) => void
}

/** Takes the amount of the real statement, and asks which late charges are not on it. */
export function StatementSheet({ sheet, about, today, onSave }: StatementSheetProps) {
  const { key, name, cardId, statementDate, amount: counted } = about
  const [typed, setTyped] = useState("")
  const [hasTried, setTried] = useState(false)
  const [notOnIt, setNotOnIt] = useState<readonly string[]>([])
  const write = useWriteAmount()
  const late = useAnswer(moneyContracts.lateCharges, { cardId, statementDate })

  const amount = readAmount(typed)
  // With as much on it as was counted, or more, nothing is missing from it.
  const isLower = amount !== null && amount < counted
  const { confirmStatement } = moneyContracts
  const { data, error } = confirmStatement.input.safeParse({
    ...{ accountId: cardId, statementDate, amount: amount ?? Number.NaN },
    nextBill: isLower ? notOnIt : [],
    onlyFirst: true,
  })
  const problem = hasTried ? error?.issues[0]?.message : undefined

  return (
    <ResponsiveSheet
      open={sheet.open}
      onOpenChange={sheet.onOpenChange}
      title={`${name} bill`}
      description={`The app counted ${write(counted)} up to ${dateText(statementDate, today)}.`}
    >
      <SheetForm
        save="Save"
        onSave={() => {
          setTried(true)
          if (data === undefined || (isLower && late.is !== "there")) return
          onSave(key, act(confirmStatement, data, `${name} bill saved`))
          sheet.onOpenChange(false)
        }}
      >
        <FormField
          label="Amount on your statement"
          {...(problem !== undefined && { error: problem })}
        >
          <AmountInput typed={typed} onType={setTyped} />
        </FormField>
        {isLower &&
          (late.is === "loading" ? (
            <RowsLoading />
          ) : late.is === "failed" ? (
            <TryAgain why={late.why} onRetry={late.retry} />
          ) : (
            late.data.charges.length > 0 && (
              <fieldset>
                <legend className="text-sm font-semibold">On this bill?</legend>
                <p className="mt-0.5 mb-1.5 text-sm text-muted-foreground">
                  Untick what your statement does not have. It goes on the next bill.
                </p>
                {late.data.charges.map(({ id, title, date, amount: charge }) => (
                  <CheckRow
                    key={id}
                    label={`${title}, ${shortDayText(date, today)}, ${write(charge)}`}
                    checked={!notOnIt.includes(id)}
                    onChange={(isOn) => {
                      setNotOnIt((before) =>
                        isOn ? before.filter((one) => one !== id) : [...before, id],
                      )
                    }}
                  />
                ))}
              </fieldset>
            )
          ))}
      </SheetForm>
    </ResponsiveSheet>
  )
}
