import { describe, expect, it } from "vitest"
import type { MoneyLists } from "@/modules/money/domain"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  goalRow,
  idOf,
  itemRow,
  startCategories,
  startTypes,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { openMoney } from "../../../../tests/memory/money-app"
import { type Repeating, repeatingIn, type StoredItem } from "../domain"
import { checkItem, type ItemDraft, newItem, startItem } from "./item-draft"

/* Christmas Day 2026. */

const today = "2026-12-25"
const [house, subscriptions] = ["House", "Subscriptions"].map((name) => categoryOf(name).id)
const app = await openMoney({
  accountTypes: startTypes,
  accounts: [accountRow("Main bank"), cardRow("Everyday card", { position: 1 })],
  balanceChecks: [checkRow("Main bank", 20_000_00), checkRow("Everyday card", 0)],
  categories: startCategories,
  settings: [
    settingsRow({ payAccountId: idOf("Everyday card"), incomeAccountId: idOf("Main bank") }),
  ],
})
const lists: MoneyLists = await app.lists()
const snapshot = await app.snapshot()

const stored = async (change: Partial<StoredItem>): Promise<Repeating> => {
  const row = itemRow("Rent", { categoryId: house ?? null, startsOn: "2027-01-05", ...change })
  const { accountTypes, accounts, balanceChecks, categories } = {
    accountTypes: startTypes,
    accounts: [accountRow("Main bank")],
    balanceChecks: [checkRow("Main bank", 0)],
    categories: startCategories,
  }
  const world = await openMoney({ accountTypes, accounts, balanceChecks, categories, items: [row] })
  const [one] = repeatingIn(await world.snapshot())
  if (one === undefined) throw new Error("nothing goes on")
  return one
}
const check = (draft: ItemDraft, before: Repeating | null = null) =>
  checkItem(draft, { before, lists, snapshot, write: String })

describe("a new one", () => {
  it("is due in a week as a bill, and in a month as a subscription or income", () => {
    expect(newItem("bill", { lists, today, hasMainIncome: true })).toMatchObject({
      ...{ startsOn: "2027-01-01", accountId: idOf("Everyday card") },
      repeat: { unit: "month", every: 1 },
    })
    expect(newItem("subscription", { lists, today, hasMainIncome: true })).toMatchObject({
      ...{ startsOn: "2027-01-25", categoryId: subscriptions, tracksUse: true },
    })
    expect(newItem("income", { lists, today, hasMainIncome: true })).toMatchObject({
      ...{ startsOn: "2027-01-25", accountId: idOf("Main bank"), isMainIncome: false },
    })
  })

  it("is the main income when there is none", () => {
    const draft = newItem("income", { lists, today, hasMainIncome: false })
    expect(draft.isMainIncome).toBe(true)
  })

  it("says what is missing, by field", () => {
    const { input, problems } = check(newItem("bill", { lists, today, hasMainIncome: true }))
    expect(input).toBeNull()
    expect(problems).toEqual({
      name: "Give it a name.",
      amount: "Enter an amount.",
      categoryId: "Pick a category.",
    })
  })

  it("takes its category from the name, until somebody picks one", () => {
    const draft = { ...newItem("bill", { lists, today, hasMainIncome: true }), amount: "22000" }
    expect(check({ ...draft, name: "Rent" }).input?.categoryId).toBe(house)
    const picked = { ...draft, name: "Rent", categoryId: subscriptions ?? null }
    expect(check(picked).input?.categoryId).toBe(subscriptions)
  })

  it("has a trial that ends with the first charge, and a link that must be https", () => {
    const draft: ItemDraft = {
      ...newItem("subscription", { lists, today, hasMainIncome: true }),
      ...{ name: "Films", amount: "649", isTrial: true, cancelUrl: " https://films.example " },
    }
    expect(check(draft).input).toMatchObject({
      ...{ amount: 649_00, startsOn: "2027-01-25", trialEnds: "2027-01-25" },
      cancelUrl: "https://films.example",
    })
    expect(check({ ...draft, cancelUrl: "http://films.example" }).problems).toEqual({
      cancelUrl: "Use a link with https.",
    })
  })

  it("refuses a day that is over or that does not exist", () => {
    const draft = newItem("income", { lists, today, hasMainIncome: true })
    const wrong = (startsOn: string) => check({ ...draft, startsOn }).problems.startsOn
    expect(wrong("2026-12-24")).toBe("This day is over. Choose today or a day to come.")
    expect(wrong("")).toBe("Choose a day.")
  })
})

it("goes from no loan to another one, which happens on its day", async () => {
  const ofLoans = { typeId: typeOf("Loan").id }
  const names = ["Main bank", "Bike loan", "Car loan"] as const
  const owing = await openMoney({
    accountTypes: startTypes,
    accounts: names.map((name) => accountRow(name, name === "Main bank" ? {} : ofLoans)),
    balanceChecks: names.map((name) => checkRow(name, 0)),
    items: [
      itemRow("Drawn", {
        ...{ entryKind: "move", label: "move", rule: { repeats: "once" }, startsOn: "2027-01-05" },
        ...{ accountId: idOf("Bike loan"), toAccountId: idOf("Main bank") },
      }),
    ],
  })
  const seen = await owing.snapshot()
  const [before] = repeatingIn(seen)
  if (before === undefined) throw new Error("nothing planned")
  const about = { before, lists: await owing.lists(), snapshot: seen, write: String }
  const draft = startItem(before)
  expect(checkItem(draft, about).problems).toEqual({})
  expect(checkItem({ ...draft, toAccountId: idOf("Car loan") }, about).problems).toEqual({
    toAccountId: "Money between two loans is recorded on the day it moves.",
  })
})

describe("the goal of one", () => {
  it("goes with it while its transfer changes the savings, and not to another account", async () => {
    const goalId = idOf("Bike")
    const saving = await openMoney({
      accountTypes: startTypes,
      accounts: [accountRow("Main bank"), accountRow("Savings", { typeId: typeOf("Savings").id })],
      balanceChecks: [checkRow("Main bank", 0), checkRow("Savings", 0)],
      categories: startCategories,
      goals: [goalRow("Bike")],
    })
    const known = { before: null, lists: await saving.lists(), snapshot, write: String }
    const draft = {
      ...newItem("bill", { lists, today, hasMainIncome: true }),
      ...{ name: "Bike shop", amount: "500", categoryId: house ?? null, goalId },
    }
    expect(checkItem({ ...draft, accountId: idOf("Savings") }, known).input?.goalId).toBe(goalId)
    expect(checkItem({ ...draft, accountId: idOf("Main bank") }, known).input?.goalId).toBeNull()
  })
})

describe("one that is there", () => {
  it("opens as it is, and is sent without an amount when nothing was touched", async () => {
    const before = await stored({
      rule: { repeats: "month", every: 1, day: 31 },
      startsOn: "2027-02-28",
    })
    const draft = startItem(before)
    expect(draft).toMatchObject({ name: "Rent", startsOn: "2027-02-28", amount: undefined })
    expect(check(draft, before).input).toEqual({
      ...{ id: before.item.id, version: 1, entryKind: "out", label: "bill" },
      ...{ accountId: idOf("Main bank"), toAccountId: null, name: "Rent" },
      ...{ categoryId: house, rule: { repeats: "month", every: 1, day: 31 } },
      ...{ startsOn: "2027-02-28", isMainIncome: false },
      ...{ trialEnds: null, tracksUse: false, cancelUrl: null, goalId: null },
    })
  })

  it("keeps a trial with its day, and one that is over just as it was", async () => {
    const about = { label: "subscription", categoryId: subscriptions ?? null } as const
    const ahead = await stored({ ...about, startsOn: "2027-01-05", trialEnds: "2027-01-05" })
    const draft = startItem(ahead)
    expect(draft.isTrial).toBe(true)
    expect(check({ ...draft, startsOn: "2027-01-09" }, ahead).input?.trialEnds).toBe("2027-01-09")
    expect(check({ ...draft, isTrial: false }, ahead).input?.trialEnds).toBeNull()

    const over = await stored({ ...about, startsOn: "2026-11-05", trialEnds: "2026-12-05" })
    expect(startItem(over).isTrial).toBe(false)
    expect(check(startItem(over), over).input?.trialEnds).toBe("2026-12-05")
  })

  it("is no main income any more once it happens only once", async () => {
    const salary = await stored({
      ...{ entryKind: "in", label: "income", categoryId: categoryOf("Salary").id },
      isMainIncome: true,
    })
    const draft = startItem(salary)
    expect(draft.isMainIncome).toBe(true)
    expect(check({ ...draft, repeat: null }, salary).input).toMatchObject({
      ...{ isMainIncome: false, rule: { repeats: "once" } },
    })
  })
})
