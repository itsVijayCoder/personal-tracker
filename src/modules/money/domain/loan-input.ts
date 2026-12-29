import * as z from "zod"
import { id } from "@/shared/id"
import { accountInput } from "./account-input"
import { asksGoals } from "./goal-input"
import { amountInput } from "./limits"

const payment = amountInput("Enter what you pay each month.")

/** "Make this my plan", with what Plan showed. It is refused when any of it is not so any more. */
export const saveLoanPlanInput = z
  .strictObject({
    /** The one that anything extra goes to first. */
    loanId: id,
    /** Its payment each month as it was shown, and as it is to be. */
    was: payment,
    now: payment,
    ...asksGoals,
  })
  .refine(({ was, now }) => now > was, { path: ["now"], error: "This is nothing extra." })
export type SaveLoanPlanInput = z.infer<typeof saveLoanPlanInput>

/**
 * What becomes of the payment of a loan that is paid off: it ends, and goes to the next loan where
 * somebody says so. Sent with what the card on Home showed.
 */
export const endLoanPaymentInput = z.strictObject({
  loanId: id,
  /** What is paid each month on it. */
  amount: payment,
  /** The loan that gets it, with its payment as it was shown. Null when it only ends. */
  to: z.strictObject({ loanId: id, was: payment }).nullable(),
  ...asksGoals,
})
export type EndLoanPaymentInput = z.infer<typeof endLoanPaymentInput>

/** "Move to a loan": what a card owes, or a part of it, is owed on a loan from now on. */
export const moveToLoanInput = z
  .strictObject({
    /** Of the transfer that is made. */
    id,
    cardId: id,
    loanId: id,
    amount: amountInput("Enter an amount."),
    /** The loan itself, when it is made for this. It begins with nothing on it. */
    newLoan: accountInput.nullable(),
    ...asksGoals,
  })
  .refine(({ loanId, newLoan }) => newLoan === null || newLoan.id === loanId, {
    path: ["loanId"],
    error: "This is another loan.",
  })
export type MoveToLoanInput = z.infer<typeof moveToLoanInput>
