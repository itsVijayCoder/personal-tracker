import { describe, expect, it } from "vitest"
import { budgetTone, leftOfBudget, suggestedBudget } from "."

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

describe("the colour of a budget", () => {
  it.each([
    [900_00, 0, "plain"],
    [900_01, 0, "near"],
    [1_000_00, 0, "near"],
    [1_000_01, 0, "over"],
  ])("with ₹1,000 and %i paise spent is %s", (spent, largestBill, tone) => {
    expect(budgetTone(1_000_00, spent, largestBill)).toBe(tone)
  })

  it("is not amber for rent, which is one bill and nearly all of it", () => {
    expect(budgetTone(23_000_00, 22_500_00, 22_000_00)).toBe("plain")
    // A bill that is half of it explains nothing.
    expect(budgetTone(1_000_00, 950_00, 500_00)).toBe("near")
    // Over is over.
    expect(budgetTone(22_000_00, 22_500_00, 22_000_00)).toBe("over")
  })
})
