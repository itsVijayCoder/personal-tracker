"use client"

import { BillRows, PaysRow } from "@/modules/timeline/ui"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { Asked } from "../../domain"
import type { PartProps } from "./part"

interface PaysProps extends Pick<PartProps, "change"> {
  asked: Asked
  /** What was typed. */
  amount: Paise | null
  today: DateKey
}

/** "This is your rent": asks what the entry pays, so that nothing is counted twice. */
export const Pays = ({ asked: { offers, bills }, amount: typed, today, change }: PaysProps) => (
  <>
    {offers.map(({ match, answer }) => {
      const { id, item, amount, isAlike, replaces, due } = match
      return (
        <PaysRow
          key={id}
          title={`This is your ${item.name}`}
          wants={{ amount, isAlike, isTaken: replaces.length > 0, due }}
          {...{ typed, today, answer }}
          onAnswer={(is) => {
            change({ do: "pays", match, is })
          }}
        />
      )
    })}
    <BillRows
      {...{ bills, typed, today }}
      onAnswer={(offer, is) => {
        change({ do: "paysBill", offer, is })
      }}
    />
  </>
)
