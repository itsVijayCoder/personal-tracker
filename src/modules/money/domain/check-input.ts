import * as z from "zod"
import { dateKey } from "@/shared/date"
import { id } from "@/shared/id"
import { asksGoals } from "./goal-input"
import { amountLimits, tooMuch } from "./limits"

/** An item or a card by its id, and the day of it that is meant. */
const rowKey = z.string().max(60)
/** More than can be due on one account in the days around today. */
const mostRows = 200

/** One planned thing as the screen showed it, and what somebody said about it. */
const answeredRow = z.strictObject({
  key: rowKey,
  /** What it does to the account: below zero for what leaves it. */
  change: z.int().refine((change) => change !== 0),
  /** The account on its other side. Null for what was bought or came in. */
  otherId: id.nullable(),
  /** What the app believed: whether it had happened. */
  was: z.boolean(),
  happened: z.boolean(),
  /** "Was this before you checked?", about its other account. Null where nobody was asked. */
  beforeOther: z.boolean().nullable(),
})
export type AnsweredRow = z.infer<typeof answeredRow>

/** The real figure of an account, with every row that the screen showed and what stood there. */
export const checkInput = z.strictObject({
  /** Of the check, so that the same request again stores nothing more. */
  id,
  accountId: id,
  /** The day that the screen was about. On another one its rows are other ones. */
  date: dateKey,
  /** Signed: what is owed is below zero. */
  amount: z
    .int("Enter an amount, or 0.")
    .min(-amountLimits.most, tooMuch)
    .max(amountLimits.most, tooMuch),
  /**
   * What the app showed that it holds. The figure is judged against this, so with another one a row
   * that nobody touched may have to be answered.
   */
  expected: z.int(),
  rows: z.array(answeredRow).max(mostRows),
  /** The cash that was taken out and that nobody wrote down, when somebody said so. */
  missedWithdrawal: z.strictObject({ accountId: id, amount: z.int().min(1) }).nullable(),
  ...asksGoals,
})
export type CheckInput = z.infer<typeof checkInput>
