"use client"

import { Amount } from "@/components/patterns/amount"
import { ListRow, RowDay } from "@/components/patterns/list-row"
import type { ComingRow } from "../domain"
import { dueWords } from "./words"

type ComingLineProps = { row: ComingRow } & ({ href: string } | { onPress: () => void })

/** Something that will happen, by its day. */
export const ComingLine = ({
  row: { date, name, amount, tone, waits },
  ...way
}: ComingLineProps) => (
  <ListRow
    lead={<RowDay date={date} />}
    title={name}
    {...(waits !== null && { note: dueWords[waits].waits })}
    value={<Amount value={amount} tone={tone} sign={tone === "moved" ? "auto" : "always"} />}
    {...way}
  />
)
