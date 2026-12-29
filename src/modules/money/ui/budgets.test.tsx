import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { setPreferences } from "@/components/preferences/preferences"
import { timelineContracts } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import {
  categoryOf,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  startCategories,
} from "../../../../tests/fixtures/lists"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { WithAddress } from "../../../../tests/helpers/address"
import {
  behind,
  button,
  field,
  gone,
  message,
  open,
  press,
  putBehind,
  screenForEach,
  sheet,
} from "../../../../tests/helpers/entry-screen"
import { refuse } from "../../../../tests/helpers/fake-server"
import { moneyContracts } from "../domain"
import { Budgets, CategoryList, CategoryScreen, SpendingScreen } from "."
// Fetched before the first test, so that no test waits for it to be built.
import "./spending-lists"
import "./one-category"
import "./category-sheet"
import "./category-list"
import "./budget-sheets"

/*
 * Christmas Day 2026, in months from the 1st. December so far: ₹8,000 of rent as a bill, ₹940 of
 * food and ₹300 of travel. An internet bill of ₹700 is due on the 28th. November: ₹8,000 of rent and
 * ₹4,210 of food.
 */
const [food, travel, house] = [categoryOf("Food"), categoryOf("Travel"), categoryOf("House")]
const rent = itemRow("Rent", { categoryId: house.id, amount: 8_000_00, startsOn: "2027-01-05" })
const internet = itemRow("Internet", {
  ...{ categoryId: categoryOf("Bills").id, amount: 700_00, startsOn: "2026-12-28" },
  rule: { repeats: "month", every: 1, day: 28 },
})
const bought = (name: string, date: DateKey, amount: number, categoryId: string) =>
  entryRow(name, { note: name, date, amount, categoryId })
const paidRent = (date: DateKey) =>
  entryRow(`Rent of ${date}`, {
    ...{ note: "Rent", date, amount: 8_000_00, categoryId: house.id, itemId: rent.id },
  })
const tracked = (trackingSince: DateKey, monthlyBudget: number | null = null) =>
  settingsRow({ trackingSince, monthlyBudget, payAccountId: idOf("Main bank") })
const names = ["Main bank", "Everyday card", "Cash", "Bike loan", "Savings", "Ravi"]
const has = (budgets: Partial<Record<string, number>>, month: number | null = null) => ({
  categories: startCategories.map((one) => ({ ...one, budget: budgets[one.name] ?? null })),
  settings: [tracked("2026-10-01", month)],
})
const behindIt = {
  ...has({}),
  balanceChecks: names.map((name) =>
    checkRow(name, name === "Main bank" ? 90_000_00 : 0, { date: "2026-10-01" }),
  ),
  items: [rent, internet],
  transactions: [
    paidRent("2026-11-05"),
    bought("Dinner", "2026-11-10", 4_210_00, food.id),
    paidRent("2026-12-05"),
    bought("Lunch", "2026-12-21", 940_00, food.id),
    bought("Auto", "2026-12-24", 300_00, travel.id),
  ],
}
const withBudgets = (...budgets: Parameters<typeof has>) =>
  putBehind({ ...behindIt, ...has(...budgets) })

screenForEach(behindIt)
const { pathname } = window.location
const cleanAddress = () => {
  window.history.replaceState(null, "", pathname)
}
beforeEach(cleanAddress)
afterEach(cleanAddress)

const part = (name: string) => page.getByRole("region", { name, exact: true })
const words = (where: { query: () => Element | null }) =>
  (where.query()?.textContent ?? "").replaceAll(/\s+/g, " ")
const partSays = (name: string, text: string | RegExp) =>
  expect.poll(() => words(part(name))).toMatch(text)
const says = (text: string | RegExp) =>
  expect.poll(() => words({ query: () => document.body })).toMatch(text)
const draw = (content: ReactNode, address = "") => {
  window.history.replaceState(null, "", `${pathname}${address}`)
  open(<WithAddress>{content}</WithAddress>)
}
const stored = async () => {
  const { monthlyBudget, categories } = await behind.app.lists()
  const own = categories.flatMap(({ name, budget }) => (budget === null ? [] : [[name, budget]]))
  return { month: monthlyBudget, ...(Object.fromEntries(own) as Record<string, number>) }
}

describe("Budgets on Plan", () => {
  it("show the month, and each category with the one that is most used up first", async () => {
    await withBudgets({ Food: 1_000_00, Travel: 200_00, House: 8_500_00 }, 20_000_00)
    draw(<Budgets />)
    await partSays("Budgets", /₹9,240 ?of ₹20,000 this month/)
    await partSays(
      "Budgets",
      /Travel ?₹300 ?₹100 over your ₹200 budget.*House ?₹8,000 ?₹500 left of ₹8,500.*Food ?₹940 ?Only ₹60 left of ₹1,000/,
    )
    const meters = part("Budgets").getByRole("meter")
    await expect.element(meters.first()).toHaveAttribute("aria-valuetext", "46%")
    await expect
      .element(part("Budgets").getByRole("link", { name: /^Travel/ }))
      .toHaveAttribute("href", `/money/category?id=${travel.id}`)
  })

  it("leave out one on a category that is hidden", async () => {
    await withBudgets({ Food: 1_000_00, Travel: 200_00 })
    const { id, version } = travel
    await behind.app.removeCategory({ id, version })
    draw(<Budgets />)
    await partSays("Budgets", "Only ₹60 left of ₹1,000")
    expect(words(part("Budgets"))).not.toMatch("Travel")
  })

  it("say that they count what was added, in the month in which somebody began", async () => {
    await putBehind({
      ...behindIt,
      ...has({}, 20_000_00),
      settings: [tracked("2026-12-12", 20_000_00)],
    })
    draw(<Budgets />)
    await partSays("Budgets", "of ₹20,000 this month, by what you added here")
  })

  it("write no amount while amounts are hidden, nor on which side of it one is", async () => {
    await withBudgets({ Travel: 200_00 }, 20_000_00)
    setPreferences({ hidden: true })
    draw(<Budgets />)
    await partSays("Budgets", "₹•••• left of or over ₹••••")
    expect(words(part("Budgets"))).not.toMatch(/\d/)
    await press("Change monthly budget")
    await expect.element(field("Amount")).toHaveValue("")
    expect(words(sheet("Monthly budget"))).not.toMatch(/\d/)
  })

  it("can be tried again when the month did not come", async () => {
    behind.server.on(moneyContracts.month, () => refuse("rule", "Try later."))
    draw(<Budgets />)
    await expect.element(part("Budgets").getByRole("button", { name: "Try again" })).toBeVisible()
  })

  describe("of the month", () => {
    it("can be changed, taken away and brought back", async () => {
      await withBudgets({}, 20_000_00)
      draw(<Budgets />)
      await press("Change monthly budget")
      await expect.element(field("Amount")).toHaveValue("20,000")
      const says = (text: string) => expect.poll(() => words(sheet("Monthly budget"))).toMatch(text)
      await says("₹10,760 left this month")
      await userEvent.fill(field("Amount"), "9000")
      await says("₹240 over this month")
      await press("Save budget")
      await gone("Monthly budget")
      await partSays("Budgets", /₹9,240 ?of ₹9,000 this month/)
      await expect.poll(message).toBe("Budget saved")

      await press("Change monthly budget")
      await userEvent.clear(field("Amount"))
      await press("Save budget")
      await expect.poll(message).toBe("Budget removed")
      expect(await stored()).toEqual({ month: null })
    })

    it.each([
      ["nearly all of it is spent", 10_000_00, /₹10,000 this month.*Nearly used up/],
      ["more is spent", 9_000_00, /₹9,000 this month.*₹240 over/],
    ])("says so in words when %s, and not while amounts are hidden", async (_, budget, text) => {
      await withBudgets({}, budget)
      draw(<Budgets />)
      await partSays("Budgets", text)
      setPreferences({ hidden: true })
      await partSays("Budgets", "₹••••")
      expect(words(part("Budgets"))).not.toMatch(/Nearly used up|over/)
    })

    it("says nothing more while there is enough left", async () => {
      await withBudgets({}, 20_000_00)
      draw(<Budgets />)
      await partSays("Budgets", /of ₹20,000 this month/)
      expect(words(part("Budgets"))).not.toMatch(/Nearly used up|over/)
    })

    it("says no more than is known in the month in which somebody began", async () => {
      const began = (monthlyBudget: number) =>
        putBehind({
          ...{ ...behindIt, ...has({ Food: 1_000_00, Travel: 2_000_00, House: 5_000_00 }) },
          settings: [tracked("2026-12-04", monthlyBudget)],
        })
      await began(20_000_00)
      draw(<Budgets />)
      await partSays("Budgets", /of ₹20,000 this month, by what you added here/)
      const rows =
        /₹3,000 over your ₹5,000 budget, by what you added here.*Only ₹60 left of ₹1,000, by what you added here.*₹1,700 left of ₹2,000, by what you added here/
      await partSays("Budgets", rows)
      await press("Change monthly budget")
      const says = (text: string) => expect.poll(() => words(sheet("Monthly budget"))).toMatch(text)
      await says("₹10,760 left this month, by what you added here")
      await userEvent.fill(field("Amount"), "9000")
      await says("₹240 over this month, by what you added here")
      await press("Save budget")
      await partSays("Budgets", /₹9,000 this month, by what you added here.*₹240 over/)
      // What came back before may be missing as well, so it is neither the least nor the most.
      expect(words(part("Budgets"))).not.toMatch(/[Aa]t (most|least)/)
    })

    it("has to be an amount", async () => {
      draw(<Budgets />)
      await press(/^Monthly budget/)
      await userEvent.fill(field("Amount"), "0")
      await press("Save budget")
      await expect.element(page.getByRole("alert").filter({ hasText: "Use ₹1" })).toBeVisible()
      await userEvent.fill(field("Amount"), "many")
      await expect.element(page.getByRole("alert").filter({ hasText: "Enter" })).toBeVisible()
      expect(await stored()).toEqual({ month: null })
    })

    it("is not written over when another device has changed it", async () => {
      await withBudgets({}, 20_000_00)
      draw(<Budgets />)
      await press("Change monthly budget")
      await behind.app.saveBudget({ month: { was: 20_000_00, now: 25_000_00 }, categories: [] })
      await userEvent.fill(field("Amount"), "9000")
      await press("Save budget")
      await expect.poll(message).toMatch("changed somewhere else")
      expect(await stored()).toEqual({ month: 25_000_00 })
    })
  })

  describe("while there are none", () => {
    it("offers them after a full month, and stores them only when asked", async () => {
      draw(<Budgets />)
      await partSays("Budgets", "In November you spent ₹12,210.")
      await press("See what would fit")
      const offer = sheet("Budgets from November")
      await expect.poll(() => words(offer)).toMatch(/All of it ?₹12,210 spent ?₹12,500/)
      await expect.poll(() => words(offer)).toMatch(/House ?₹8,000 spent ?₹8,000/)
      await expect.poll(() => words(offer)).toMatch(/Food ?₹4,210 spent ?₹4,500/)
      expect(await stored()).toEqual({ month: null })
      await press("Use these budgets")
      await gone("Budgets from November")
      await expect.poll(message).toBe("Budgets saved")
      expect(await stored()).toEqual({ month: 12_500_00, House: 8_000_00, Food: 4_500_00 })
      await partSays("Budgets", /₹9,240 ?of ₹12,500 this month/)
    })

    it("offers nothing before there was a full month", async () => {
      await putBehind({ ...behindIt, settings: [tracked("2026-11-02")] })
      draw(<Budgets />)
      await partSays("Budgets", "After your first full month")
      await expect.element(button("See what would fit")).not.toBeInTheDocument()
    })
  })
})

describe("Spending", () => {
  const figure = () => says(/Spent this month₹9,240/)

  it("says what is left of the month, and how much of that is for bills", async () => {
    await withBudgets({}, 20_000_00)
    draw(<SpendingScreen buttons={null} />)
    await figure()
    await says("₹10,760 left of ₹20,000, ₹700 of it for bills")
  })

  it("says so when the bills to come are more than what is left", async () => {
    await withBudgets({}, 9_500_00)
    draw(<SpendingScreen buttons={null} />)
    await says("₹260 left of ₹9,500, with ₹700 of bills to come")
  })

  it.each([20_000_00, 9_500_00])(
    "tells nothing of whether the rest covers the bills while amounts are hidden (%i)",
    async (month) => {
      setPreferences({ hidden: true })
      await withBudgets({}, month)
      draw(<SpendingScreen buttons={null} />)
      await says("₹•••• left of or over ₹••••, with ₹•••• of bills to come")
    },
  )

  it("says by how much it is over", async () => {
    await withBudgets({}, 9_000_00)
    draw(<SpendingScreen buttons={null} />)
    await says("₹240 over your ₹9,000 budget")
  })

  it("says that bills are not in it while nobody knows them", async () => {
    await withBudgets({}, 20_000_00)
    behind.server.on(timelineContracts.home, () => refuse("rule", "Try later."))
    draw(<SpendingScreen buttons={null} />)
    await says("₹10,760 left of ₹20,000, before bills to come")
  })

  it("keeps the days of a month that is over", async () => {
    await withBudgets({ Food: 1_000_00 }, 20_000_00)
    draw(<SpendingScreen buttons={null} />, "?month=2026-11-01")
    await says("1 Nov to 30 Nov")
    await partSays("Where it went", /Food ?₹4,210/)
  })

  it("keeps the days of the month in which somebody began", async () => {
    await putBehind({ ...behindIt, settings: [tracked("2026-12-12", 20_000_00)] })
    draw(<SpendingScreen buttons={null} />)
    await says(/1 Dec to 3[01] Dec, by what you added here/)
  })

  it("says no more of a budget than is known in that month", async () => {
    await putBehind({ ...behindIt, ...has({ Food: 1_000_00 }), settings: [tracked("2026-12-12")] })
    draw(<SpendingScreen buttons={null} />)
    await partSays("Where it went", /Food ?₹940 ?Only ₹60 left of ₹1,000, by what you added here/)
  })

  it("shows how far each budget is used", async () => {
    await withBudgets({ Food: 1_000_00 })
    draw(<SpendingScreen buttons={null} />)
    await partSays("Where it went", /Food ?₹940 ?Only ₹60 left of ₹1,000.*Travel ?₹300/)
  })
})

describe("a category", () => {
  it("shows what is left of its budget, in this month", async () => {
    await withBudgets({ Food: 5_000_00 })
    draw(<CategoryScreen />, `?id=${food.id}`)
    await says("this month, ₹4,060 left of ₹5,000")
    await expect.element(page.getByRole("meter")).toHaveAttribute("aria-valuetext", "18%")
    await says("Budget ₹5,000")
    await userEvent.click(page.getByRole("radio", { name: /^November/ }))
    await says("in November")
    await expect.element(page.getByRole("meter")).not.toBeInTheDocument()
  })

  it("says that only little of it is left, as the bar does by its colour", async () => {
    await withBudgets({ Food: 1_000_00 })
    draw(<CategoryScreen />, `?id=${food.id}`)
    await says("this month, Only ₹60 left of ₹1,000")
  })

  it("says no more than is known in the month in which somebody began", async () => {
    await putBehind({ ...behindIt, ...has({ Food: 5_000_00 }), settings: [tracked("2026-12-12")] })
    draw(<CategoryScreen />, `?id=${food.id}`)
    await says("this month, ₹4,060 left of ₹5,000, by what you added here")
  })

  it("says of a month from before somebody began that only what was added is known", async () => {
    await putBehind({ ...behindIt, settings: [tracked("2026-12-12")] })
    draw(<CategoryScreen />, `?id=${food.id}`)
    await userEvent.click(page.getByRole("radio", { name: /^November/ }))
    await says("in November, by what you added here")
  })

  it("is measured by none while it is hidden, as that counts nowhere", async () => {
    await putBehind({
      ...behindIt,
      categories: behindIt.categories.map((one) =>
        one.id === food.id ? { ...one, budget: 5_000_00, hidden: true } : one,
      ),
    })
    draw(<CategoryScreen />, `?id=${food.id}`)
    await says("₹940")
    await says("this month")
    await expect.element(page.getByRole("meter")).not.toBeInTheDocument()
    expect(words({ query: () => document.body })).not.toMatch(/left of|Budget ₹/)
  })

  it("gets one in its form, and loses it when the field is emptied", async () => {
    draw(<CategoryScreen />, `?id=${food.id}`)
    await press("Edit this category")
    await userEvent.fill(field("Monthly budget"), "5,000")
    await press("Save changes")
    await says("this month, ₹4,060 left of ₹5,000")
    await press("Edit this category")
    await expect.element(field("Monthly budget")).toHaveValue("5,000")
    await userEvent.clear(field("Monthly budget"))
    await press("Save changes")
    await expect.element(page.getByRole("meter")).not.toBeInTheDocument()
    expect(await stored()).toEqual({ month: null })
  })

  it("keeps a hidden budget that nobody touched", async () => {
    await withBudgets({ Food: 5_000_00 })
    setPreferences({ hidden: true })
    draw(<CategoryScreen />, `?id=${food.id}`)
    await press("Edit this category")
    await expect.element(field("Monthly budget")).toHaveValue("")
    await userEvent.fill(field("Name"), "Meals")
    await press("Save changes")
    await expect.poll(stored).toEqual({ month: null, Meals: 5_000_00 })
  })

  it("of income has no budget", async () => {
    draw(<CategoryList />)
    await userEvent.click(page.getByRole("radio", { name: "Income" }))
    await press(/^Salary/)
    await expect.element(field("Name")).toBeVisible()
    await expect.element(field("Monthly budget")).not.toBeInTheDocument()
  })
})

it("the list of categories says what the budgets add up to", async () => {
  await withBudgets({ Food: 5_000_00, Travel: 2_000_00 }, 20_000_00)
  draw(<CategoryList />)
  await says(/Food ?No smaller categories ?₹5,000/)
  await says("Budgets add up to ₹7,000. Your monthly budget is ₹20,000.")
  await userEvent.click(page.getByRole("radio", { name: "Income" }))
  await expect.element(page.getByText("Budgets add up")).not.toBeInTheDocument()
})
