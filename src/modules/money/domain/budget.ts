import { type Paise, rupees } from "@/shared/money"

/** Budgets are advice: they change no other figure. Below zero when more was spent. */
export const leftOfBudget = (budget: Paise, spending: Paise): Paise => budget - spending

const step = rupees(500)

/** The budget to offer for what a full month really cost. Null when it cost nothing. */
export const suggestedBudget = (spent: Paise): Paise | null =>
  spent > 0 ? Math.ceil(spent / step) * step : null

/** From here on a budget is nearly used up. */
const nearly = 0.9
/** One bill that is so much of a category explains it. */
const mostly = 0.8

/**
 * How a category stands against its budget. One that is mostly a single bill, such as rent, is
 * nearly used up every month, which is no news.
 */
export function budgetTone(
  budget: Paise,
  spending: Paise,
  largestBill: Paise,
): "plain" | "near" | "over" {
  if (spending > budget) return "over"
  if (spending <= budget * nearly || largestBill > spending * mostly) return "plain"
  return "near"
}
