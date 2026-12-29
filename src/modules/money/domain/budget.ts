import * as z from "zod"
import { id } from "@/shared/id"
import { type Paise, rupees } from "@/shared/money"
import { amountInput } from "./limits"
import type { ListedCategory, MoneyLists } from "./lists"
import type { MonthTotals } from "./month-totals"
import type { MonthView } from "./months"

/** The budget of a month, for all of it or for one category. Null for none. */
export const budgetAmount = amountInput("Enter an amount.").nullable()

/** A budget that was seen, and what it is to be. Another one that is stored by now is not replaced. */
const newBudget = z.strictObject({ was: z.int().nullable(), now: budgetAmount })
export const budgetInput = z.strictObject({
  /** For everything that is spent. Null leaves it as it is. */
  month: newBudget.nullable(),
  categories: z.array(newBudget.extend({ id })).max(100, "Use 100 at most."),
})
export type BudgetInput = z.infer<typeof budgetInput>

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

type Spent = Pick<MonthTotals, "spending" | "byCategory">

export interface BudgetLine {
  category: ListedCategory
  budget: Paise
  spent: Paise
  tone: ReturnType<typeof budgetTone>
}

export const mayHaveBudget = ({
  kind,
  parentId,
  hidden,
}: Pick<ListedCategory, "kind" | "parentId" | "hidden">): boolean =>
  kind === "out" && parentId === null && !hidden

/** Every category with a budget and what was spent on it, the one that is most used up first. */
export const budgetLines = (
  categories: readonly ListedCategory[],
  byCategory: Spent["byCategory"],
): readonly BudgetLine[] =>
  categories
    .flatMap((category) => {
      const { budget } = category
      if (budget === null || !mayHaveBudget(category)) return []
      const own = byCategory.find(({ id }) => id === category.id)
      const spent = own?.amount ?? 0
      return [{ category, budget, spent, tone: budgetTone(budget, spent, own?.largestBill ?? 0) }]
    })
    .sort((a, b) => b.spent / b.budget - a.spent / a.budget)

export interface BudgetOffer {
  month: Paise
  categories: readonly { category: ListedCategory; spent: Paise; budget: Paise }[]
}

/**
 * What to start with, from a month that is over. Null while there is any budget, and for a month
 * of which not every day is known.
 */
export function budgetsToOffer(
  { categories, monthlyBudget }: Pick<MoneyLists, "categories" | "monthlyBudget">,
  { month, trackingSince, totals }: Pick<MonthView, "month" | "trackingSince"> & { totals: Spent },
): BudgetOffer | null {
  const open = categories.filter(mayHaveBudget)
  if (monthlyBudget !== null || open.some(({ budget }) => budget !== null)) return null
  if (trackingSince === null || trackingSince > month.start) return null
  const offered = totals.byCategory.flatMap(({ id, amount }) => {
    const category = open.find((one) => one.id === id)
    const budget = suggestedBudget(amount)
    return category === undefined || budget === null ? [] : [{ category, spent: amount, budget }]
  })
  // The month has room for all of them, and for what is in none.
  const others = totals.spending - offered.reduce((sum, { spent }) => sum + spent, 0)
  const together = offered.reduce((sum, { budget }) => sum + budget, 0)
  const all = together + (suggestedBudget(others) ?? 0)
  return all === 0 ? null : { month: all, categories: offered }
}

/** How far the sky of a month turns, from 0 to 1, with the bills that are still to come. */
export const budgetWarmth = (budget: Paise, spent: Paise, toCome: Paise): number =>
  Math.min(1, Math.max(0, (spent + toCome - budget * 0.95) / (budget * 0.1)))
