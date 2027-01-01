import { describe, expect, it } from "vitest"
import { categoryOf, idOf } from "../../../../tests/fixtures/lists"
import {
  type Category,
  budgetInput,
  budgetLines,
  budgetsToOffer,
  budgetTone,
  budgetWarmth,
  leftOfBudget,
  type ListedCategory,
  type MonthTotals,
  suggestedBudget,
} from "."

const listed = (row: Category, budget: number | null = null): ListedCategory => ({
  ...row,
  budget,
  uses: 0,
})
const [food, travel, house, salary] = ["Food", "Travel", "House", "Salary"].map(categoryOf) as [
  Category,
  Category,
  Category,
  Category,
]
/** The category, what was spent on it and, when it had one, its largest bill. */
type Spending = readonly [string | null, number, number?]
const spentOn = (...some: readonly Spending[]) =>
  some.map(([id, amount, largestBill = 0]): MonthTotals["byCategory"][number] => ({
    ...{ id, amount, largestBill, parts: [{ id, amount }] },
  }))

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

describe("the budgets of a month", () => {
  const lines = (categories: ListedCategory[], ...some: Spending[]) =>
    budgetLines(categories, spentOn(...some)).map(({ category, spent, tone }) => [
      category.name,
      spent,
      tone,
    ])

  it("are in the order in which they are used up", () => {
    const all = [listed(food, 10_000_00), listed(travel, 1_000_00), listed(house, 24_000_00)]
    expect(lines(all, [food.id, 9_500_00], [house.id, 22_000_00, 22_000_00])).toEqual([
      ["Food", 9_500_00, "near"],
      ["House", 22_000_00, "plain"],
      // Nothing was spent on it.
      ["Travel", 0, "plain"],
    ])
    expect(lines(all, [travel.id, 1_000_01], [food.id, 9_500_00])[0]).toEqual([
      "Travel",
      1_000_01,
      "over",
    ])
  })

  it("leave out a category without one, and one that is hidden", () => {
    const hidden = listed({ ...travel, hidden: true }, 1_000_00)
    expect(lines([listed(food), hidden], [food.id, 500_00], [travel.id, 900_00])).toEqual([])
  })
})

describe("the budgets offered after a month", () => {
  const month = (...some: Spending[]) => ({
    month: { name: "2026-11" as const, start: "2026-11-01" as const, end: "2026-11-30" as const },
    trackingSince: "2026-11-01" as const,
    totals: {
      spending: some.reduce((sum, [, amount]) => sum + amount, 0),
      byCategory: spentOn(...some),
    },
  })
  const lists = (...categories: ListedCategory[]) => ({ categories, monthlyBudget: null })
  const all = lists(listed(food), listed(travel), listed(house), listed(salary))
  const spent = month([house.id, 22_000_00], [food.id, 4_210_00], [travel.id, 0])

  it("are one for each category with spending, and one for all of it", () => {
    const offer = budgetsToOffer(all, spent)
    expect(offer?.categories.map(({ category, ...rest }) => [category.name, rest])).toEqual([
      ["House", { spent: 22_000_00, budget: 22_000_00 }],
      ["Food", { spent: 4_210_00, budget: 4_500_00 }],
    ])
    // As much as those together, so that whoever keeps to each keeps to the month.
    expect(offer?.month).toBe(26_500_00)
  })

  it("leave room for what is in none of them", () => {
    const hidden = lists(listed(food), listed({ ...travel, hidden: true }))
    const offer = budgetsToOffer(
      hidden,
      month([food.id, 4_210_00], [travel.id, 300_00], [null, 250_00]),
    )
    expect(offer?.categories).toHaveLength(1)
    // 4,500 and, for the 550 of the others, 1,000.
    expect(offer?.month).toBe(5_500_00)
  })

  it("are one for the month alone when no category that may have one was used", () => {
    const hidden = lists(listed(food), listed({ ...travel, hidden: true }))
    expect(budgetsToOffer(hidden, month([travel.id, 4_210_00]))).toEqual({
      month: 4_500_00,
      categories: [],
    })
  })

  it("are none for a month that was not seen from its first day", () => {
    expect(budgetsToOffer(all, { ...spent, trackingSince: "2026-11-02" })).toBeNull()
    expect(budgetsToOffer(all, { ...spent, trackingSince: null })).toBeNull()
  })

  it("are none once there is any budget", () => {
    expect(budgetsToOffer({ ...all, monthlyBudget: 50_000_00 }, spent)).toBeNull()
    expect(budgetsToOffer(lists(listed(food, 5_000_00), listed(house)), spent)).toBeNull()
    // One on a category that is hidden is nowhere to be seen.
    const old = listed({ ...travel, hidden: true }, 1_000_00)
    expect(budgetsToOffer(lists(listed(food), old), spent)).not.toBeNull()
  })

  it("are none after a month without spending", () => {
    expect(budgetsToOffer(all, month())).toBeNull()
    expect(budgetsToOffer(all, month([food.id, -200_00]))).toBeNull()
  })
})

describe("the sky of a month with a budget", () => {
  it.each([
    [60_000_00, 5_000_00, 0],
    [60_000_00, 6_500_00, 0],
    [60_000_00, 10_000_00, 0.5],
    [73_500_00, 0, 1],
    [90_000_00, 0, 1],
  ])("of ₹70,000 with %i spent and %i to come is %d warm", (spent, toCome, warmth) => {
    expect(budgetWarmth(70_000_00, spent, toCome)).toBeCloseTo(warmth)
  })
})

describe("what a form may send", () => {
  const one = (now: number | null) => ({
    month: { was: null, now },
    categories: [{ id: idOf("Food"), was: 500_00, now: null }],
  })
  it("is an amount within the limits, or none", () => {
    expect(budgetInput.safeParse(one(500_00)).success).toBe(true)
    expect(budgetInput.safeParse(one(null)).success).toBe(true)
    expect(budgetInput.safeParse(one(0)).error?.issues[0]?.message).toBe("Use ₹1 or more.")
    expect(budgetInput.safeParse(one(2_00_00_000_00)).success).toBe(false)
  })
})
