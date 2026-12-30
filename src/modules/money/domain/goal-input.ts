import * as z from "zod"
import { id } from "@/shared/id"
import type { FromGoal, GoalsQuestion } from "./goals"
import { amountInput, amountLimits, tooMuch, zeroOrMore } from "./limits"
import type { MoneyLists } from "./lists"
import { nameInput, nameKey } from "./name"

/** More goals than anybody saves for at once. */
const mostGoals = 100

/** The answer to "Which goal did it come from?", sent with the change that was asked about. */
const fromGoals = z
  .array(z.strictObject({ goalId: id, amount: z.int().min(1) }) satisfies z.ZodType<FromGoal>)
  .min(1)
  .max(mostGoals)

/** For every change that can take away what goals hold. Left out until somebody was asked. */
export const asksGoals = { fromGoals: fromGoals.optional() }

/** A new goal has version 0, and names its own id. */
export const goalInput = z.strictObject({
  id,
  version: z.int().min(0),
  name: nameInput,
  target: amountInput("Enter how much you need."),
  monthly: amountInput("Enter an amount, or leave it empty.").nullable(),
  /** What of the savings is for it already. Only a new one is asked. */
  opening: zeroOrMore.optional(),
})
export type GoalInput = z.infer<typeof goalInput>

const held = z.int().min(0).max(amountLimits.most, tooMuch)
/**
 * What goals hold, as somebody saw it, and what they are to hold. `was` is below nothing for one that
 * is short. Each names what it stores, so that the same request again never counts twice.
 */
export const correctGoalsInput = z.strictObject({
  /** How much was missing, for the answer to where it came from. It is no answer to another amount. */
  over: z.int().min(1).optional(),
  goals: z
    .array(z.strictObject({ id, goalId: id, was: z.int(), now: held }))
    .min(1)
    .max(mostGoals)
    .refine((all) => new Set(all.map(({ goalId }) => goalId)).size === all.length, {
      error: "Each goal once.",
    }),
})
export type CorrectGoalsInput = z.infer<typeof correctGoalsInput>

const question = z.object({
  over: z.coerce.number(),
  goals: z.preprocess(
    (text) => JSON.parse(String(text)) as unknown,
    z.array(z.object({ id, name: z.string(), holds: z.int() })),
  ),
})
/** The question as it goes with an answer that says no, and back. */
export const questionAsked = ({ over, goals }: GoalsQuestion): Record<string, string> => ({
  over: String(over),
  goals: JSON.stringify(goals),
})
export const questionIn = (detail: Record<string, string>): GoalsQuestion => question.parse(detail)

export const moreThanFree = "That is more than is free in your savings."

/** What is wrong with a goal in the lists as they are now, for the form and the server alike. */
export function goalProblems(
  { id: own, name, version, opening = 0 }: GoalInput,
  { goals, setAside }: Pick<MoneyLists, "goals" | "setAside">,
): Partial<Record<"name" | "opening", string>> {
  const isTaken = goals.some(
    (one) => one.id !== own && !one.ended && nameKey(one.name) === nameKey(name),
  )
  return {
    ...(isTaken && { name: "You already have a goal with that name." }),
    ...(version === 0 && opening > setAside.free && { opening: moreThanFree }),
  }
}
