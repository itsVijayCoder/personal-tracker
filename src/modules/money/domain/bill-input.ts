import * as z from "zod"
import { dateKey } from "@/shared/date"
import { id } from "@/shared/id"
import { filledEntry } from "./entry-input"
import { asksGoals } from "./goal-input"
import { amountLimits, tooMuch } from "./limits"

/** One bill of a card, by the day it was made on. It may have no row of its own yet. */
export const billInput = z.strictObject({ cardId: id, statementDate: dateKey })
export type BillInput = z.infer<typeof billInput>

/** What went to the card for all that is left on a bill. It is refused when that has changed since. */
export const payBillInput = billInput.extend({ entry: filledEntry, ...asksGoals })
export type PayBillInput = z.infer<typeof payBillInput>

/** Says that a bill has not gone out yet. */
export const reopenBillInput = billInput.extend(asksGoals)
export type ReopenBillInput = z.infer<typeof reopenBillInput>

/** More charges than anybody makes in the last days of a bill. */
const mostMoved = 200

/** What the real statement says. */
export const statementInput = z.strictObject({
  accountId: id,
  statementDate: dateKey,
  /** Below zero for a card in credit. */
  amount: z
    .int("Enter an amount.")
    .min(-amountLimits.most, tooMuch)
    .max(amountLimits.most, tooMuch),
  /** Of the charges of its last days, those that are not on it. The others are. */
  nextBill: z.array(id).max(mostMoved),
  /**
   * Set by who asks about a bill that nobody has compared yet. Refused once somebody has, as an old
   * screen must not take the place of a newer answer.
   */
  onlyFirst: z.literal(true).optional(),
  ...asksGoals,
})
export type StatementInput = z.infer<typeof statementInput>
