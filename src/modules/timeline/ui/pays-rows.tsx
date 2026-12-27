"use client"

import { ChoiceRow } from "@/components/patterns/choice-row"
import { SettingRow } from "@/components/patterns/setting-row"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { dateText } from "@/components/text/day"
import type { BillOffer } from "@/modules/entry/domain"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"

const answers = [
  { value: "no", label: "No" },
  { value: "yes", label: "Yes" },
] as const

/** What may be paid by an entry: what it takes, and its day. */
interface Wanted {
  amount: Paise
  isAlike: boolean
  isTaken: boolean
  due: DateKey
}

interface PaysRowProps {
  title: string
  wants: Wanted
  /** What was typed. It is shown beside what is due when the two are far apart. */
  typed: Paise | null
  today: DateKey
  answer: "yes" | "no" | null
  onAnswer: (is: boolean) => void
}

/** "This is your rent": one question about what an entry pays. */
export function PaysRow({ title, wants, typed, today, answer, onAnswer }: PaysRowProps) {
  const write = useWriteAmount()
  const { amount, isAlike, isTaken, due } = wants
  const both = isAlike || typed === null ? "" : ` and not ${write(typed)}`
  return (
    <SettingRow
      title={title}
      note={`${write(amount)}${both}, ${isTaken ? "taken as paid on" : "due"} ${dateText(due, today)}`}
      control={
        <ChoiceRow
          label={title}
          value={answer}
          onChange={(said) => {
            onAnswer(said === "yes")
          }}
          options={answers}
        />
      }
    />
  )
}

interface BillRowsProps extends Pick<PaysRowProps, "typed" | "today"> {
  bills: readonly BillOffer[]
  onAnswer: (offer: BillOffer, is: boolean) => void
}

/** Which bill of its card a transfer pays, one question after the other. */
export const BillRows = ({ bills, typed, today, onAnswer }: BillRowsProps) =>
  bills.map((offer) => {
    const { cardId, name, bill, amount, isAlike, answer } = offer
    return (
      <PaysRow
        key={`${cardId} ${bill.statementDate}`}
        title={`This pays the bill of ${name}`}
        wants={{ amount, isAlike, isTaken: bill.taken > 0, due: bill.dueDate }}
        {...{ typed, today, answer }}
        onAnswer={(is) => {
          onAnswer(offer, is)
        }}
      />
    )
  })
