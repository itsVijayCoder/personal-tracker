import { beforeEach, describe, expect, it } from "vitest"
import type { CategoryInput } from "../../src/modules/money/domain"
import {
  accountRow,
  categoryOf,
  categoryRow,
  checkRow,
  idOf,
  itemRow,
  startCategories,
  startTypes,
} from "../fixtures/lists"
import type { MoneyApp } from "../memory/money-app"
import { moneyWorlds, refusal } from "./money-worlds"

const [food, travel, salary] = [categoryOf("Food"), categoryOf("Travel"), categoryOf("Salary")]
const lunch = categoryRow("Lunch", { parentId: food.id })

describe.each(moneyWorlds)("budgets in %s", (_, open) => {
  let app: MoneyApp
  beforeEach(async () => {
    app = await open({
      accountTypes: startTypes,
      accounts: [accountRow("Main bank")],
      balanceChecks: [checkRow("Main bank", 60_000_00)],
      categories: [...startCategories, lunch],
      items: [itemRow("Rent", { startsOn: "2027-01-05", categoryId: food.id })],
    })
  })

  /** What is stored, by the names of the categories that have one. */
  const budgets = async () => {
    const { monthlyBudget, categories } = await app.lists()
    const own = categories.flatMap(({ name, budget }) => (budget === null ? [] : [[name, budget]]))
    return { month: monthlyBudget, ...(Object.fromEntries(own) as Record<string, number>) }
  }
  const find = async (id: string) => {
    const found = (await app.lists()).categories.find((one) => one.id === id)
    if (found === undefined) throw new Error("no such category")
    return found
  }
  const form = async (id: string, change: Partial<CategoryInput>): Promise<CategoryInput> => {
    const { version, kind, name, icon, budget } = await find(id)
    const smaller = id === food.id ? [{ id: lunch.id, name: "Lunch" }] : []
    return { id, version, kind, name, icon: icon ?? "food", budget, smaller, ...change }
  }
  const both = {
    month: { was: null, now: 40_000_00 },
    categories: [
      { id: food.id, was: null, now: 6_000_00 },
      { id: travel.id, was: null, now: 2_000_00 },
    ],
  }

  it("start empty", async () => {
    expect(await budgets()).toEqual({ month: null })
  })

  it("are stored together, and one Undo takes all of them back", async () => {
    const saved = await app.saveBudget(both)
    expect(await budgets()).toEqual({ month: 40_000_00, Food: 6_000_00, Travel: 2_000_00 })
    await app.undo(saved)
    expect(await budgets()).toEqual({ month: null })
  })

  it("are stored once when the request comes again", async () => {
    await app.saveBudget(both)
    expect(await app.saveBudget(both)).toEqual({ changeId: null })
  })

  it("never change what is safe to spend, or anything else that is known of the money", async () => {
    const before = await app.snapshot()
    await app.saveBudget(both)
    expect(await app.snapshot()).toEqual(before)
  })

  it("of the month alone can be set, changed and taken away", async () => {
    const month = (was: number | null, now: number | null) =>
      app.saveBudget({ month: { was, now }, categories: [] })
    await month(null, 30_000_00)
    await month(30_000_00, 35_000_00)
    expect(await budgets()).toEqual({ month: 35_000_00 })
    await month(35_000_00, null)
    expect(await budgets()).toEqual({ month: null })
  })

  it("that another device has changed since are not written over", async () => {
    await app.saveBudget(both)
    const old = { month: { was: null, now: 50_000_00 }, categories: [] }
    expect(await refusal(app.saveBudget(old))).toBe(
      "The budget was changed somewhere else in the meantime.",
    )
    const one = { month: null, categories: [{ id: food.id, was: null, now: 9_000_00 }] }
    expect(await refusal(app.saveBudget(one))).toBe(
      "The budget was changed somewhere else in the meantime.",
    )
    expect(await budgets()).toMatchObject({ month: 40_000_00, Food: 6_000_00 })
  })

  it("belong to main categories for expenses that are shown", async () => {
    const { id, version } = await find(food.id)
    await app.removeCategory({ id, version })
    const about = (id: string) =>
      refusal(app.saveBudget({ month: null, categories: [{ id, was: null, now: 500_00 }] }))
    const never = "A budget belongs to a main category for expenses."
    expect(await about(salary.id)).toBe(never)
    expect(await about(lunch.id)).toBe(never)
    expect(await about(food.id)).toBe(never)
    expect(await about(idOf("Nothing"))).toBe("This was deleted somewhere else in the meantime.")
    const twice = both.categories.slice(1)
    expect(await refusal(app.saveBudget({ month: null, categories: [...twice, ...twice] }))).toBe(
      "One category is there twice.",
    )
  })

  describe("in the form of a category", () => {
    it("is stored with it, and undone with it", async () => {
      const saved = await app.saveCategory(await form(food.id, { budget: 6_000_00, name: "Meals" }))
      expect(await budgets()).toEqual({ month: null, Meals: 6_000_00 })
      await app.undo(saved)
      expect(await budgets()).toEqual({ month: null })
    })

    it("can come with a new one", async () => {
      const id = idOf("Pets")
      const pets = { id, version: 0, kind: "out", name: "Pets", icon: "pet" } as const
      await app.saveCategory({ ...pets, budget: 1_500_00, smaller: [] })
      expect(await budgets()).toEqual({ month: null, Pets: 1_500_00 })
    })

    it("is refused for income", async () => {
      expect(await refusal(app.saveCategory(await form(salary.id, { budget: 500_00 })))).toBe(
        "Only expense categories have a budget.",
      )
    })
  })

  it("stay with a category that is hidden, and come back with it", async () => {
    await app.saveBudget(both)
    const seen = await find(food.id)
    const hidden = await app.removeCategory({ id: seen.id, version: seen.version })
    expect(hidden.deleted).toBe(false)
    expect(await find(food.id)).toMatchObject({ hidden: true, budget: 6_000_00 })
    const { id, version } = await find(food.id)
    await app.showCategory({ id, version })
    expect(await find(food.id)).toMatchObject({ hidden: false, budget: 6_000_00 })
  })
})
