import type { Page } from "@playwright/test"
import { add, balanceOf, button, choice, field, openAdd, type } from "../helpers/add-screen"
import { entryRow } from "../fixtures/lists"
import { ageChecks } from "../helpers/database"
import {
  addAccount,
  addAccounts,
  addItem,
  insertEntries,
  insertStartLists,
  readLists,
} from "../helpers/lists"
import { expectNothingSideways, look } from "../helpers/look"
import { expect, test } from "../helpers/story"

/* What repeats and what lies ahead, as somebody adds it. */

const state = process.env.E2E_STATE ?? ""

test.beforeEach(async ({ page }) => {
  await addAccounts(page, await insertStartLists(state))
  await ageChecks(state)
  await page.goto("/money")
})

test("an entry pays the bill that it looks like, and is taken back", async ({ page, isMobile }) => {
  const before = (await balanceOf(page, "Main bank")) ?? 0
  await openAdd(page)
  await type(page, "2000")
  await field(page, "Note").fill("Rent")
  await choice(page, "House").click()
  await button(page, "When Today").click()
  await page.getByLabel("Another day").fill("2026-12-28")
  await button(page, "Save ₹2,000").click()
  await expect(page.getByText("Rent added for Mon, 28 Dec")).toBeVisible()
  await expect(add(page)).toBeHidden()

  await openAdd(page)
  await type(page, "30")
  await choice(page, "House").click()
  await expect(page.getByText("₹2,000 and not ₹30, due Mon, 28 Dec")).toBeVisible()
  await look(page, "pays-off")
  await expectNothingSideways(page, isMobile)
  await button(page, "Delete last").click()
  await button(page, "Delete last").click()
  await type(page, "1900")
  await expect(page.getByText("₹2,000, due Mon, 28 Dec")).toBeVisible()
  await look(page, "pays")
  await button(page, "Save ₹1,900").click()
  await expect(page.getByText("₹1,900 paid for Rent")).toBeVisible()
  await expect(add(page)).toBeHidden()
  expect(await balanceOf(page, "Main bank")).toBe(before - 1_900_00)

  await page.goto("/money/entries")
  await button(page, /1,900/).click()
  await button(page, "Delete").click()
  await expect(page.getByRole("dialog", { name: "What about Rent?" })).toBeVisible()
  await look(page, "let-go")
  await button(page, "It has not gone out yet").click()
  await expect(page.getByText("Entry deleted")).toBeVisible()
  await expect.poll(() => balanceOf(page, "Main bank")).toBe(before)
})

test("rent repeats, insurance lies ahead, and a trial is free", async ({ page, isMobile }) => {
  test.slow()
  const before = await balanceOf(page, "Main bank")
  await openAdd(page)
  await type(page, "2000")
  await field(page, "Note").fill("Rent")
  await choice(page, "House").click()
  await button(page, "Repeat, payback No").click()
  await choice(page, "Monthly").click()
  await look(page, "repeat")
  await expectNothingSideways(page, isMobile)
  await button(page, "More").click()
  await expect(button(page, "Repeat, payback Every 2 months")).toBeVisible()
  await look(page, "repeat-every-2")
  await button(page, "Save ₹2,000").click()
  await expect(page.getByText("₹2,000 saved to House. Repeats every 2 months")).toBeVisible()
  await expect(add(page)).toBeHidden()
  expect(await balanceOf(page, "Main bank")).toBe((before ?? 0) - 2_000_00)

  await openAdd(page)
  await type(page, "12000")
  await field(page, "Note").fill("Insurance")
  await choice(page, "Bills").click()
  await button(page, "When Today").click()
  await page.getByLabel("Another day").fill("2027-01-12")
  await look(page, "day-ahead")
  await expectNothingSideways(page, isMobile)
  await button(page, "Save ₹12,000").click()
  await expect(page.getByText("Insurance added for Tue, 12 Jan")).toBeVisible()
  await expect(add(page)).toBeHidden()
  expect(await balanceOf(page, "Main bank")).toBe((before ?? 0) - 2_000_00)

  await openAdd(page)
  await type(page, "499")
  await choice(page, "Subscriptions").click()
  await button(page, "Repeat, payback No").click()
  await choice(page, "Monthly").click()
  await page.getByRole("switch", { name: "Free trial" }).click()
  await look(page, "trial")
  await expectNothingSideways(page, isMobile)
  await field(page, "Where to cancel it").fill("http://example.com")
  await expect(button(page, "Check the link")).toBeDisabled()
  await look(page, "cancel-link-wrong")

  await choice(page, "Transfer").click()
  await look(page, "transfer-repeat-closed")
  await button(page, "Repeat No").click()
  await choice(page, "Yearly").click()
  await look(page, "transfer-repeat")
  await expectNothingSideways(page, isMobile)
})

test("bills, a subscription and a salary are kept on one page", async ({ page, isMobile }) => {
  test.slow()
  await page.getByRole("link", { name: "Plan", exact: true }).click()
  await page.getByRole("link", { name: "Bills and subscriptions" }).click()
  await expect(page.getByRole("heading", { name: "Bills and subscriptions" })).toBeVisible()
  const list = (name: string) => page.getByRole("region", { name })
  const sheet = (name: string) => page.getByRole("dialog", { name, exact: true })
  await expect(list("Bills")).toBeVisible()
  await look(page, "bills-empty")

  const fill = async (name: string, amount: string) => {
    await field(page, "Name").fill(name)
    await field(page, "Amount").fill(amount)
  }
  // The page has a button of the same name, so the sheet has to be gone first.
  const store = async (name: string, action: string) => {
    await sheet(name).getByRole("button", { name: action }).click()
    await expect(sheet(name)).toBeHidden()
  }
  await button(page, "Add bill").click()
  await fill("Rent", "22000")
  await look(page, "new-bill")
  await expectNothingSideways(page, isMobile)
  await store("New bill", "Add bill")
  await expect(list("Bills")).toContainText("Rent")
  await button(page, "Add bill").click()
  await fill("Insurance", "12000")
  await choice(page, "Yearly").click()
  await choice(page, "Bills").click()
  await page.getByLabel("Due next on").fill("2027-08-08")
  await store("New bill", "Add bill")
  await expect(list("Bills")).toContainText("Insurance")

  await button(page, "Add subscription").click()
  await fill("Films", "649")
  await field(page, "Where to cancel it").fill("https://films.example/cancel")
  await look(page, "new-subscription")
  await store("New subscription", "Add subscription")
  await expect(list("Subscriptions")).toContainText("₹649 a month")

  await button(page, "Add income").click()
  await fill("Salary", "80000")
  await page.getByLabel("Comes next on").fill("2026-12-25")
  await look(page, "new-income")
  await store("New income", "Add income")
  await expect(list("Salary and other income")).toContainText("Not in yet")
  await page.reload()
  await expect(list("Bills")).toBeVisible()
  await look(page, "bills")
  await expectNothingSideways(page, isMobile)

  await list("Subscriptions").getByRole("button", { name: /Films/ }).click()
  await button(page, "Used it today").click()
  await expect(sheet("Films")).toContainText("once")
  await expect(page.getByText("Films used once this week")).toBeVisible()
  await look(page, "subscription")
  await expectNothingSideways(page, isMobile)
  await button(page, "Cancel it").click()
  await expect(page.getByRole("link", { name: "Open cancel page" })).toBeVisible()
  await look(page, "cancelled")
  await button(page, "Undo").click()
  await expect(list("Subscriptions")).toContainText("Films")

  const before = (await balanceOf(page, "Main bank")) ?? 0
  await list("Salary and other income")
    .getByRole("button", { name: /Salary/ })
    .click()
  await expect(sheet("Salary")).toContainText("Not in yet, due today")
  await look(page, "salary-due")
  await button(page, "It came in").click()
  await expect(page.getByText("Salary came in")).toBeVisible()
  await expect.poll(() => balanceOf(page, "Main bank")).toBe(before + 80_000_00)
})

/** A card that the main bank pays, checked months ago. */
async function addTravelCard(page: Page) {
  const lists = await readLists(page)
  const { accounts, categories } = lists
  const bank = accounts.find(({ name }) => name === "Main bank")?.id ?? ""
  const terms = { statementDay: 20, dueDay: 8, paidFromId: bank, limit: null }
  const travel = { name: "Travel card", type: "Credit card", colour: "blue", opening: 0 } as const
  const card = await addAccount(page, lists, travel, terms)
  await ageChecks(state, "months")
  return { bank, card, categories }
}

test("a card bill that was taken as paid gives way to a person", async ({ page, isMobile }) => {
  test.slow()
  const { card, categories } = await addTravelCard(page)
  const bought = { accountId: card, categoryId: categories[0]?.id ?? null }
  await insertEntries(state, [
    entryRow("Shoes", { ...bought, note: "Shoes", amount: 2_450_00, date: "2026-11-10" }),
    entryRow("Socks", { ...bought, note: "Socks", amount: 300_00, date: "2026-12-24" }),
  ])
  await page.reload()
  const before = await balanceOf(page, "Main bank")
  expect(await balanceOf(page, "Travel card")).toBe(-300_00)

  await openAdd(page)
  await choice(page, "Transfer").click()
  await button(page, "Pay Travel card").click()
  await expect(page.getByText("₹2,450 and not ₹300, taken as paid on Tue, 8 Dec")).toBeVisible()
  await expect(button(page, "Say what it pays")).toBeDisabled()
  await look(page, "card-bill-asked")
  await expectNothingSideways(page, isMobile)
  await choice(page, "No").click()
  // Nothing is on the bill that is out since.
  await expect(page.getByText("Pays the bill due")).toHaveCount(0)
  await look(page, "card-bill-other")
  await choice(page, "Yes").click()
  await look(page, "card-bill-this")
  await button(page, "Save ₹2,450").click()
  await expect(add(page)).toBeHidden()
  // It took the place of the other one, so both hold what they held.
  expect(await balanceOf(page, "Main bank")).toBe(before)
  expect(await balanceOf(page, "Travel card")).toBe(-300_00)

  await page.goto("/money/entries")
  await button(page, /Travel card bill.*2,450/).click()
  await button(page, "Delete").click()
  await expect(page.getByText("Entry deleted")).toBeVisible()
  await page.goto("/money")
  await page.getByRole("link", { name: "Plan", exact: true }).click()
  await page.getByRole("link", { name: "Bills and subscriptions" }).click()
  const bills = page.getByRole("region", { name: "Card bills" })
  await expect(bills).toContainText("₹2,450")
  await look(page, "card-bills")
  await expectNothingSideways(page, isMobile)
  await bills.getByRole("button", { name: /Travel card/ }).click()
  await expect(button(page, "Save ₹2,450")).toBeVisible()
  await look(page, "card-bill-open")
  await button(page, "Save ₹2,450").click()
  await expect(add(page)).toBeHidden()
  await expect(bills).toHaveCount(0)
  expect(await balanceOf(page, "Main bank")).toBe(before)
})

test("a planned transfer to a card says which bill it pays", async ({ page, isMobile }) => {
  const { bank, card, categories } = await addTravelCard(page)
  await insertEntries(state, [
    entryRow("Shoes", {
      ...{ accountId: card, categoryId: categories[0]?.id ?? null },
      ...{ note: "Shoes", amount: 2_450_00, date: "2026-11-10" },
    }),
  ])
  await addItem(page, {
    ...{ entryKind: "move", label: "move", accountId: bank, toAccountId: card, categoryId: null },
    ...{ name: "Card payment", amount: 2_450_00, startsOn: "2026-12-25" },
    ...{ rule: { repeats: "once" }, isMainIncome: false },
    ...{ trialEnds: null, tracksUse: false, cancelUrl: null },
  })
  await page.goto("/money/bills")
  const before = await balanceOf(page, "Main bank")
  await button(page, /Card payment/).click()
  await expect(button(page, "Say what it pays")).toBeDisabled()
  await look(page, "planned-card-asked")
  await expectNothingSideways(page, isMobile)
  await page
    .getByRole("radiogroup", { name: "This pays the bill of Travel card" })
    .getByRole("radio", { name: "Yes" })
    .click()
  await look(page, "planned-card-this")
  await button(page, "It is done").click()
  await expect(page.getByText("Card payment is done")).toBeVisible()
  await expect.poll(() => balanceOf(page, "Travel card")).toBe(0)
  expect(await balanceOf(page, "Main bank")).toBe(before)
})
