import type { Change } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import type { Paise } from "@/shared/money"
import type { UseCase } from "@/shared/use-case"
import { type BudgetInput, mayHaveBudget } from "../domain"
import type { MoneyPorts, MoneyRows } from "./ports"
import { gone } from "./rows"

/** Whether a budget is new. One that somebody else has changed since it was seen stays as it is. */
function isNew(stored: Paise | null, { was, now }: { was: Paise | null; now: Paise | null }) {
  if (stored === now) return false
  if (stored === was) return true
  throw new AppError("conflict", "The budget was changed somewhere else in the meantime.")
}

/** Stores the budget of the month and those of any categories. They are advice and change no figure. */
export const makeSaveBudget =
  ({ money, commit }: MoneyPorts): UseCase<BudgetInput, { changeId: string | null }> =>
  async ({ month, categories }, context) => {
    const { settings, categories: stored } = await money.lists(context.today)
    if (new Set(categories.map(({ id }) => id)).size < categories.length) {
      throw new AppError("rule", "One category is there twice.")
    }
    const changes = categories.flatMap((budget): Change<MoneyRows>[] => {
      const before = stored.find(({ id }) => id === budget.id)
      if (before === undefined) throw gone()
      if (!mayHaveBudget(before)) {
        throw new AppError("rule", "A budget belongs to a main category for expenses.")
      }
      const after = { ...before, budget: budget.now }
      return isNew(before.budget, budget)
        ? [{ op: "update", table: "categories", before, after }]
        : []
    })
    if (month !== null && isNew(settings.monthlyBudget, month)) {
      const after = { ...settings, monthlyBudget: month.now }
      changes.push({ op: "update", table: "settings", before: settings, after })
    }
    if (changes.length === 0) return { changeId: null }
    const label = categories.length === 0 ? "Monthly budget" : "Budgets"
    return commit.commit(changes, { label, undo: true }, context)
  }
