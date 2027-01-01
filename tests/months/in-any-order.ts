import type { MonthTotals } from "../../src/modules/money/domain"

const byId = <T extends { id: string | null }>(all: readonly T[]): T[] =>
  all.toSorted((a, b) => ((a.id ?? "") < (b.id ?? "") ? -1 : 1))

/** The same amounts, whatever comes first of those that are as large. */
export const inAnyOrder = ({ byCategory, byAccount, ...rest }: MonthTotals) => ({
  ...rest,
  byCategory: byId(byCategory).map((one) => ({ ...one, parts: byId(one.parts) })),
  byAccount: byId(byAccount),
})
