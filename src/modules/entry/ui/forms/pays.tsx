"use client"

import { ChoiceRow } from "@/components/patterns/choice-row"
import { SettingRow } from "@/components/patterns/setting-row"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { dateText } from "@/components/text/day"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Asked } from "../../domain"
import type { PartProps } from "./part"

const answers = [
  { value: "no", label: "No" },
  { value: "yes", label: "Yes" },
] as const

interface PaysProps extends Pick<PartProps, "change"> {
  asked: Asked
  /** What was typed. It is shown beside what is due when the two are far apart. */
  amount: Paise | null
  today: DateKey
}

/** "This is your rent": asks what the entry pays, so that nothing is counted twice. */
export function Pays({ asked: { offers, bills }, amount, today, change }: PaysProps) {
  const write = useWriteAmount()
  const noteOf = (
    wants: Paise,
    isAlike: boolean,
    when: "due" | "taken as paid on",
    due: DateKey,
  ) => {
    const both = isAlike || amount === null ? "" : ` and not ${write(amount)}`
    return `${write(wants)}${both}, ${when} ${dateText(due, today)}`
  }
  return (
    <>
      {offers.map(({ match, answer }) => (
        <PaysRow
          key={match.id}
          title={`This is your ${match.item.name}`}
          note={noteOf(
            match.amount,
            match.isAlike,
            match.replaces.length > 0 ? "taken as paid on" : "due",
            match.due,
          )}
          answer={answer}
          onAnswer={(is) => {
            change({ do: "pays", match, is })
          }}
        />
      ))}
      {bills.map((offer) => (
        <PaysRow
          key={`${offer.cardId} ${offer.bill.statementDate}`}
          title={`This pays the bill of ${offer.name}`}
          note={noteOf(
            offer.amount,
            offer.isAlike,
            offer.bill.taken > 0 ? "taken as paid on" : "due",
            offer.bill.dueDate,
          )}
          answer={offer.answer}
          onAnswer={(is) => {
            change({ do: "paysBill", offer, is })
          }}
        />
      ))}
    </>
  )
}

interface PaysRowProps {
  title: string
  note: string
  answer: "yes" | "no" | null
  onAnswer: (is: boolean) => void
}

const PaysRow = ({ title, note, answer, onAnswer }: PaysRowProps) => (
  <SettingRow
    title={title}
    note={note}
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
