import * as z from "zod"
import { dateKey } from "@/shared/date"
import { id } from "@/shared/id"
import { asksGoals } from "./goal-input"
import { amountLimits } from "./limits"
import type { MoneyLists } from "./lists"
import { nameInput, nameKey } from "./name"

/** Somebody new to lend to or borrow from, who names their own id. */
export const personInput = z.strictObject({ id, name: nameInput })
export type PersonInput = z.infer<typeof personInput>

/** The person who has this name already, however it is written. */
export const personCalled = (name: string, { people }: Pick<MoneyLists, "people">) =>
  people.find((one) => nameKey(one.name) === nameKey(name))

/** More than anybody has planned with one person. */
const mostPlanned = 100

/** "Call it even", with what the sheet showed. It is refused when any of it is not so any more. */
export const settlePersonInput = z.strictObject({
  /** Of the entry that is made. */
  id,
  personId: id,
  /** What was open: above zero they owe you, below zero you owe them. */
  balance: z.int().refine((open) => open !== 0, "Nothing is open."),
  categoryId: id,
  /** What was planned to pay it back, each by its next day. It ends. A few paise can be left of it. */
  ends: z
    .array(
      z.strictObject({ itemId: id, due: dateKey, amount: z.int().min(1).max(amountLimits.most) }),
    )
    .max(mostPlanned),
  ...asksGoals,
})
export type SettlePersonInput = z.infer<typeof settlePersonInput>
