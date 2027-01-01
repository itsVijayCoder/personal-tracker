import type { Page } from "@playwright/test"
import { checkRow, entryRow, idOf } from "../fixtures/lists"
import { savedFor, trackedSince, twoMonths } from "../fixtures/two-months"
import { add, button, field, type } from "../helpers/add-screen"
import { changeSettings } from "../helpers/database"
import { insertMoney } from "../helpers/lists"
import { expectNothingSideways, look } from "../helpers/look"
import { expect, expectRefusals, test } from "../helpers/story"
import type { Start } from "../memory/world"

/* What is saved for, on Christmas Day 2026. All of the ₹44,500 of savings is in two goals. */

const state = process.env.E2E_STATE ?? ""
const savingFor = (page: Page) => page.getByRole("region", { name: "Saving for", exact: true })
const goal = (page: Page, name: string) =>
  savingFor(page).getByRole("button", { name: new RegExp(`^${name}`) })
const sheet = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true })

async function openGoals(page: Page, change: Partial<Start> = {}) {
  await insertMoney(state, { ...twoMonths, goals: savedFor, ...change })
  await changeSettings(state, { tracking_since: trackedSince })
  await page.goto("/money/plan")
  await expect(goal(page, "Goa trip")).toBeVisible()
}

test("money is put by in one tap, and a new goal starts with what is free", async ({
  page,
  isMobile,
}) => {
  await openGoals(page)
  await expect(goal(page, "Goa trip")).toContainText("₹2,500 a month gets there in 6 months")
  await goal(page, "Goa trip").click()
  const trip = sheet(page, "Goa trip")
  await expect(trip).toContainText("₹6,500 of ₹20,000")
  await look(page, "goal")
  await expectNothingSideways(page, isMobile)
  await trip.getByRole("button", { name: "₹1,000", exact: true }).click()
  await expect(page.getByText("₹1,000 saved towards Goa trip")).toBeVisible()
  await expect(goal(page, "Goa trip")).toContainText("37%")
  await button(page, "Undo").click()
  await expect(goal(page, "Goa trip")).toContainText("32%")

  await button(page, "New goal").click()
  await field(page, "Saving for").fill("New phone")
  await field(page, "How much").fill("24000")
  await expect(sheet(page, "New goal")).toContainText("₹2,000 a month gets there in a year.")
  await look(page, "goal-new")
  await expectNothingSideways(page, isMobile)
  await button(page, "Save goal").click()
  await expect(goal(page, "New phone")).toContainText("0%")
})

test("spending from the savings asks which goal it came from, on top of the entry", async ({
  page,
  isMobile,
  problems,
}) => {
  await openGoals(page)
  await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Add" }).click()
  await type(page, "4000")
  await button(page, /^Paid with/).click()
  await add(page)
    .getByRole("button", { name: /^Savings/ })
    .click()
  await page.getByRole("radio", { name: "House", exact: true }).click()
  const flag = button(page, /^Goal/)
  await flag.click()
  await look(page, "entry-goal")
  await expectNothingSideways(page, isMobile)
  await flag.click()
  await button(page, "Save ₹4,000").click()
  const question = sheet(page, "Which goal did it come from?")
  await expect(question).toContainText("Your goals would hold ₹4,000 more than you have set aside.")
  await look(page, "goal-question")
  await expectNothingSideways(page, isMobile)

  await page.keyboard.press("Escape")
  await expect(question).toHaveCount(0)
  await expect(field(page, "Amount")).toHaveText("₹4,000")
  await button(page, "Save ₹4,000").click()
  await question.getByRole("button", { name: "Emergency fund", exact: true }).click()
  await question.getByRole("button", { name: "Save", exact: true }).click()
  await expect(add(page)).toHaveCount(0)
  await expect(goal(page, "Emergency fund")).toContainText("34%")
  await expect(goal(page, "Goa trip")).toContainText("32%")
  // The browser notes the answer that is the question.
  expectRefusals(problems, 409)
})

test("an old transfer into the savings goes away, and the question comes over the entry", async ({
  page,
  problems,
}) => {
  const putBy = entryRow("Put by", {
    ...{ kind: "move", toAccountId: idOf("Savings"), amount: 5_000_00, date: "2026-12-10" },
  })
  // The transfer is what the trip was filled up with, though nobody said so on it.
  const goals = savedFor.map((one) =>
    one.name === "Goa trip" ? { ...one, opening: 11_500_00 } : one,
  )
  await insertMoney(state, {
    ...twoMonths,
    goals,
    transactions: [...twoMonths.transactions, putBy],
  })
  await changeSettings(state, { tracking_since: trackedSince })
  await page.goto(`/money/account?id=${idOf("Savings")}`)
  await page
    .getByRole("button", { name: /₹5,000/ })
    .first()
    .click()
  await button(page, "Delete").click()
  const question = sheet(page, "Which goal did it come from?")
  await expect(question).toBeVisible()
  // Closed without an answer, the transfer is still there, and it can be tried again.
  await page.keyboard.press("Escape")
  await expect(page.getByText("Not saved. Say which goal it came from")).toBeVisible()
  // While it leaves, what is typed would go into the old question.
  await expect(question).toHaveCount(0)
  await button(page, "Delete").click()
  await question.getByRole("textbox", { name: "From Goa trip" }).fill("5000")
  await question.getByRole("button", { name: "Save", exact: true }).click()
  await expect(question).toHaveCount(0)
  await page.goto("/money/plan")
  await expect(goal(page, "Goa trip")).toContainText("32%")
  expectRefusals(problems, 409)
})

test("goals that hold too much say so, and promise nothing until somebody says", async ({
  page,
  isMobile,
}) => {
  const less = checkRow("Savings", 41_500_00, { date: "2026-12-20" })
  await openGoals(page, { balanceChecks: [...twoMonths.balanceChecks, less] })
  await expect(savingFor(page)).toContainText(
    "Your goals hold ₹3,000 more than you have set aside.",
  )
  await expect(goal(page, "Goa trip")).toContainText("At most ₹6,500 of ₹20,000")
  await look(page, "plan-too-much")
  await expectNothingSideways(page, isMobile)
  await button(page, "Say where it came from").click()
  const question = sheet(page, "Which goal did it come from?")
  await question.getByRole("button", { name: "Goa trip", exact: true }).click()
  await question.getByRole("button", { name: "Save", exact: true }).click()
  await expect(goal(page, "Goa trip")).toContainText("17%")
})

test("a goal that more was spent on than was put by says what comes first", async ({
  page,
  isMobile,
}) => {
  const tickets = entryRow("Tickets", {
    ...{ accountId: idOf("Savings"), amount: 7_000_00, date: "2026-12-20" },
    goalId: idOf("Goa trip"),
  })
  const goals = savedFor.map((one) =>
    one.name === "Emergency fund" ? { ...one, opening: 30_000_00 } : one,
  )
  await openGoals(page, { goals, transactions: [...twoMonths.transactions, tickets] })
  const trip = sheet(page, "Goa trip")
  const isShort = "₹500 more was spent on this than you had put by."
  await expect(goal(page, "Goa trip")).toContainText("0%")
  await goal(page, "Goa trip").click()
  await expect(trip).toContainText("₹0 of ₹20,000")
  await expect(trip).toContainText(`${isShort} What you put by next covers that first.`)
  await look(page, "goal-short")
  await expectNothingSideways(page, isMobile)

  await trip.getByRole("button", { name: "₹1,000", exact: true }).click()
  await expect(page.getByText("₹1,000 saved towards Goa trip")).toBeVisible()
  await expect(goal(page, "Goa trip")).toContainText("2%")
  await button(page, "Undo").click()
  await expect(goal(page, "Goa trip")).toContainText("0%")

  // It starts again from nothing, and what is put by from then on is all there.
  await goal(page, "Goa trip").click()
  await trip.getByRole("button", { name: /^Change what it holds/ }).click()
  const holds = page.getByRole("dialog", { name: "What Goa trip holds" })
  await expect(holds).toContainText(`${isShort} Save ₹0 to start again from nothing`)
  await look(page, "goal-short-holds")
  await expectNothingSideways(page, isMobile)
  await holds.getByRole("button", { name: "Save", exact: true }).click()
  await expect(holds).toHaveCount(0)
  await expect(trip).not.toContainText(isShort)
  await trip.getByRole("button", { name: "₹1,000", exact: true }).click()
  await expect(goal(page, "Goa trip")).toContainText("5%")
})

test("nothing is planned and nothing is saved for yet", async ({ page, isMobile }) => {
  await insertMoney(state, { ...twoMonths, items: [], transactions: [] })
  await changeSettings(state, { tracking_since: "2026-12-20" })
  await page.goto("/money/plan")
  await expect(savingFor(page)).toContainText("Pick something to save for.")
  await look(page, "plan-empty")
  await expectNothingSideways(page, isMobile)
  await page.goto("/money/income")
  await expect(page.getByRole("heading", { name: "Money" })).toBeVisible()
  await expect(page.getByText("Reading the list…")).toHaveCount(0)
  await look(page, "income-empty")
  await expectNothingSideways(page, isMobile)
})
