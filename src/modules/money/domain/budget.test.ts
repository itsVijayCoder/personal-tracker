import { describe, expect, it } from "vitest"
import { leftOfBudget, suggestedBudget } from "."

describe("a budget", () => {
  it("has left what was not spent, and goes below zero", () => {
    expect(leftOfBudget(15_000_00, 11_500_00)).toBe(3_500_00)
    expect(leftOfBudget(15_000_00, 15_200_00)).toBe(-200_00)
    // Only refunds this month.
    expect(leftOfBudget(1_000_00, -300_00)).toBe(1_300_00)
  })
})

describe("the budget suggested after a month", () => {
  it.each([
    [4_210_00, 4_500_00],
    [4_500_00, 4_500_00],
    [4_500_01, 5_000_00],
    [1, 500_00],
  ])("for %i paise is %i", (spent, suggested) => {
    expect(suggestedBudget(spent)).toBe(suggested)
  })

  it("is none for a category that nothing was spent on", () => {
    expect(suggestedBudget(0)).toBeNull()
    expect(suggestedBudget(-300_00)).toBeNull()
  })
})
