import type { Item } from "@/modules/timeline/domain"

/** Rent of ₹22,000 on the 5th of each month, from the main bank, since June, unless told otherwise. */
export const item = (change: Partial<Item> = {}): Item => ({
  id: "rent",
  seriesId: "rent",
  entryKind: "out",
  label: "bill",
  accountId: "bank",
  toAccountId: null,
  goalId: null,
  name: "Rent",
  amount: 22_000_00,
  categoryId: null,
  rule: { repeats: "month", every: 1, day: 5 },
  startsOn: "2026-06-05",
  endsOn: null,
  isMainIncome: false,
  trialEnds: null,
  ...change,
})
