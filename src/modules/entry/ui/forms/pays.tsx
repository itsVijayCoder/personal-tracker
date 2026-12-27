"use client"

import { ChoiceRow } from "@/components/patterns/choice-row"
import { SettingRow } from "@/components/patterns/setting-row"
import { useWriteAmount } from "@/components/patterns/use-write-amount"
import { dateText } from "@/components/text/day"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Offer } from "../../domain"
import type { PartProps } from "./part"

const answers = [
  { value: "no", label: "No" },
  { value: "yes", label: "Yes" },
] as const

interface PaysProps extends Pick<PartProps, "change"> {
  offers: readonly Offer[]
  /** What was typed. It is shown beside what is due when the two are far apart. */
  amount: Paise | null
  today: DateKey
}

/** "This is your rent": asks what the entry pays, so that nothing is counted twice. */
export function Pays({ offers, amount, today, change }: PaysProps) {
  const write = useWriteAmount()
  return offers.map(({ match, answer }) => {
    const { id, due, replaces } = match
    const title =
      match.of === "item"
        ? `This is your ${match.item.name}`
        : `This pays the bill of ${match.name}`
    const isFar = !match.isAlike && amount !== null
    const both = isFar ? `${write(match.amount)} and not ${write(amount)}` : write(match.amount)
    const when = replaces.length > 0 ? "taken as paid on" : "due"
    return (
      <SettingRow
        key={id}
        title={title}
        note={`${both}, ${when} ${dateText(due, today)}`}
        control={
          <ChoiceRow
            label={title}
            value={answer}
            onChange={(said) => {
              change({ do: "pays", match, is: said === "yes" })
            }}
            options={answers}
          />
        }
      />
    )
  })
}
