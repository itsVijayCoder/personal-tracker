"use client"

import type { ReactNode } from "react"
import { Amount } from "@/components/patterns/amount"
import { Box } from "@/components/patterns/box"
import { ListRow } from "@/components/patterns/list-row"
import { Section } from "@/components/patterns/section"
import { monthlyTotal } from "../domain"
import { RepeatingRows, type RepeatingRowsProps } from "./repeating-rows"

interface RowsOrWhyProps {
  rows: ReactNode
  isEmpty: boolean
  /** What it is good for, while there is nothing in it. */
  children: string
}

/** Rows in a box, or what would stand there. */
export const RowsOrWhy = ({ rows, isEmpty, children }: RowsOrWhyProps) => (
  <Box>{isEmpty ? <p className="py-3 text-sm text-muted-foreground">{children}</p> : rows}</Box>
)

interface SubscriptionsProps extends RepeatingRowsProps {
  /** Adds one. */
  action: ReactNode
}

/** Each subscription with what it costs and how much it is used, and all of them together. */
export const Subscriptions = ({ action, ...rows }: SubscriptionsProps) => (
  <Section title="Subscriptions" action={action}>
    <RowsOrWhy
      isEmpty={rows.all.length === 0}
      rows={
        <>
          <RepeatingRows {...rows} />
          <ListRow
            title="Together"
            note="Yearly prices count as one twelfth"
            value={
              <>
                <Amount value={monthlyTotal(rows.all)} /> a month
              </>
            }
          />
        </>
      }
    >
      Films, music, storage: see what they cost together, and which ones you use.
    </RowsOrWhy>
  </Section>
)
