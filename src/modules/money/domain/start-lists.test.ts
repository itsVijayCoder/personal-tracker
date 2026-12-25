import { describe, expect, it } from "vitest"
import { categoryFor } from "@/modules/entry/domain"
import { listIcons } from "./icons"
import { startLists } from "./start-lists"

describe("the lists to start with", () => {
  const { types, categories } = startLists()

  it("are the seven types of the spec, each with its behaviour", () => {
    expect(types.map(({ name, behaviour }) => `${name}: ${behaviour}`)).toEqual([
      "Bank account: spend",
      "Credit card: card",
      "Cash: spend",
      "Wallet: spend",
      "Savings: aside",
      "Investment: aside",
      "Loan: loan",
    ])
    expect(types.filter(({ cash }) => cash).map(({ name }) => name)).toEqual(["Cash"])
  })

  it("are ten categories for expense and seven for income", () => {
    const named = (kind: string) =>
      categories.filter((one) => one.kind === kind).map(({ name }) => name)
    expect(named("out").join(", ")).toBe(
      "House, Food, Groceries, Bills, Subscriptions, Shopping, Travel, Fun, Health, Other",
    )
    expect(named("in").join(", ")).toBe(
      "Salary, Freelance, Bonus, Interest, Gift, Sold, Other income",
    )
  })

  it("stand in their order, with icons that can be chosen and an id of their own", () => {
    for (const list of [types, categories.filter(({ kind }) => kind === "out")]) {
      expect(list.map(({ position }) => position)).toEqual(list.map((_, index) => index))
    }
    for (const { icon } of [...types, ...categories]) expect(listIcons).toContain(icon)
    const ids = [...types, ...categories, ...startLists().types].map(({ id }) => id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it.each([
    ["Lunch", "out", "Food"],
    ["metro", "out", "Travel"],
    ["salary", "in", "Salary"],
  ] as const)("hold the category that the word %s stands for", (note, kind, name) => {
    const found = categoryFor(note, kind, new Map())
    const starter = found?.of === "starter" ? found.key : null
    expect(categories.find((one) => one.starter === starter)?.name).toBe(name)
  })
})
