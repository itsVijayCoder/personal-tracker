import { type Paise, rupees } from "@/shared/money"

/** Budgets are advice: they change no other figure. Below zero when more was spent. */
export const leftOfBudget = (budget: Paise, spending: Paise): Paise => budget - spending

const step = rupees(500)

/** The budget to offer for what a full month really cost. Null when it cost nothing. */
export const suggestedBudget = (spent: Paise): Paise | null =>
  spent > 0 ? Math.ceil(spent / step) * step : null
