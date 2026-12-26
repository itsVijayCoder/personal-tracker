import type { Page } from "@playwright/test"
import { addAccount, insertPastBill, insertStartLists, readLists } from "../helpers/lists"
import { expectNothingSideways, look } from "../helpers/look"
import { expect, test } from "../helpers/story"

const state = process.env.E2E_STATE ?? ""
const heading = (page: Page) => page.getByRole("heading", { level: 1 })
const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", typeof name === "string" ? { name, exact: true } : { name })
const closeSheet = async (page: Page) => {
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)
}

/** Accounts of every sort, as in the prototype. */
async function addSome(page: Page, lists: ReturnType<typeof insertStartLists>) {
  await page.goto("/settings")
  const add = (
    name: string,
    type: string,
    colour: Parameters<typeof addAccount>[2]["colour"],
    rupees: number,
    details: Parameters<typeof addAccount>[3] = {},
  ) => addAccount(page, lists, { name, type, colour, opening: rupees * 100 }, details)
  const paidFromId = await add("Main bank", "Bank account", "blue", 31_221, { counts: true })
  await add("Second bank", "Bank account", "teal", 8_500, { counts: false })
  const card = { statementDay: 26, dueDay: 15, paidFromId }
  await add("Everyday card", "Credit card", "ink", 1_801, { ...card, limit: 1_00_000_00 })
  await add("Online card", "Credit card", "violet", 1_160, { ...card, limit: null })
  await add("Cash", "Cash", "steel", 1_340, { counts: true })
  await add("Travel wallet", "Wallet", "clay", 300, { counts: true })
  await add("Savings", "Savings", "indigo", 44_500)
  await add("Personal loan", "Loan", "plum", 2_10_000, {
    paidFromId,
    payment: 9_800_00,
    paymentDay: 5,
    rateBps: 1250,
  })
}

test("everybody can use the lists, by day and by night, with large text", async ({
  page,
  isMobile,
}) => {
  test.slow()
  await addSome(page, insertStartLists(state))
  await page.goto("/settings")
  await page.getByRole("link", { name: "Money 8 accounts, 17 categories" }).click()
  await expect(heading(page)).toHaveText("Money")
  await expect(page.getByRole("link", { name: "Accounts and cards 8" })).toBeVisible()
  await look(page, "money")

  await page.getByRole("link", { name: "Accounts and cards" }).click()
  await expect(heading(page)).toHaveText("Accounts")
  await look(page, "accounts")
  await expectNothingSideways(page, isMobile)
  await button(page, "Reorder").click()
  await look(page, "reorder")
  await expectNothingSideways(page, isMobile)
  await button(page, "Done").click()

  await button(page, /^Everyday card/).click()
  await expect(page.getByRole("dialog", { name: "Edit account" })).toBeVisible()
  await look(page, "edit-card")
  await expectNothingSideways(page, isMobile)
  await closeSheet(page)

  await button(page, "New account").click()
  await look(page, "new-account")
  await page.getByRole("radio", { name: "Credit card" }).click()
  await look(page, "new-card")
  await expectNothingSideways(page, isMobile)
  await button(page, "Add credit card").click()
  await look(page, "new-card-wrong")
  await page.getByRole("radio", { name: "Loan", exact: true }).click()
  await look(page, "new-loan")
  await button(page, "New type").click()
  await expect(page.getByRole("dialog", { name: "New account type" })).toBeVisible()
  await look(page, "new-type")
  await expectNothingSideways(page, isMobile)

  await page.goto("/settings/types")
  await expect(button(page, /^Bank account 2 accounts/)).toBeVisible()
  await look(page, "types")
  await expectNothingSideways(page, isMobile)
  await button(page, /^Bank account/).click()
  await expect(page.getByRole("dialog", { name: "Edit account type" })).toBeVisible()
  await look(page, "edit-type")

  await page.goto("/settings/categories")
  await expect(button(page, /^House/)).toBeVisible()
  await look(page, "categories")
  await expectNothingSideways(page, isMobile)
  await button(page, /^Food/).click()
  await expect(page.getByRole("dialog", { name: "Edit category" })).toBeVisible()
  await field(page, "Smaller categories inside it").fill("Lunch")
  await button(page, "Add").click()
  await look(page, "edit-category")
  await expectNothingSideways(page, isMobile)
  await closeSheet(page)
  await choose(page, "Income")
  await look(page, "income")
  await button(page, "New category").click()
  await expect(page.getByRole("dialog", { name: "New income category" })).toBeVisible()
  await look(page, "new-income")
})

const field = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true })
const choose = (page: Page, name: string) => page.getByRole("radio", { name, exact: true }).click()
const said = (page: Page, words: string) => expect(page.getByText(words)).toBeVisible()

/** Fills in the form for a new account, with what its type asks. */
async function fillAccount(page: Page, type: string, given: Record<string, string>) {
  await button(page, "New account").click()
  await choose(page, type)
  for (const [name, text] of Object.entries(given)) await field(page, name).fill(text)
}
const ofCard = { "Owed now": "0", "Bill closes on day": "20", "Paid on day": "8" }

test("the lists become your own, and what was closed or hidden comes back", async ({ page }) => {
  insertStartLists(state)
  await page.goto("/settings/accounts")
  await said(page, "No accounts yet.")
  await fillAccount(page, "Bank account", { Name: "Main bank", "In it now": "31,221" })
  await button(page, "Add bank account").click()
  await said(page, "Main bank added")
  for (const name of ["Everyday card", "Other card"]) {
    await fillAccount(page, "Credit card", { Name: name, ...ofCard })
    await button(page, "Add credit card").click()
    await said(page, `${name} added`)
  }

  await button(page, "New account").click()
  await field(page, "Name").fill("Lunch card")
  await field(page, "In it now").fill("2000")
  await button(page, "New type").click()
  const type = page.getByRole("dialog", { name: "New account type" })
  await type.getByRole("textbox", { name: "Name" }).fill("Meal card")
  await type.getByRole("radio", { name: "Food" }).click()
  await type.getByRole("button", { name: "Add type" }).click()
  await expect(type).toHaveCount(0)
  await expect(field(page, "Name")).toHaveValue("Lunch card")
  await button(page, "Add meal card").click()
  await said(page, "Lunch card added")

  await button(page, /^Other card/).click()
  await field(page, "Name").fill("Online card")
  await button(page, "Save changes").click()
  await said(page, "Account saved")
  await button(page, "Reorder").click()
  for (const place of ["2 of 4", "1 of 4"]) {
    await button(page, "Move Online card up").press("Enter")
    await expect(page.getByRole("status").getByText(place)).toBeAttached()
  }
  await button(page, "Done").click()
  await said(page, "New order saved")
  const names = () =>
    page.getByRole("listitem").evaluateAll((rows) => rows.map((row) => row.textContent.trim()))
  await page.reload()
  await expect(button(page, /^Online card/)).toBeVisible()
  expect((await names()).map((row) => row.split(/(?<=card|bank)/)[0])).toEqual([
    "Online card",
    "Main bank",
    "Everyday card",
    "Lunch card",
  ])

  await button(page, /^Online card/).click()
  await button(page, "Delete this account").click()
  await said(page, "Online card deleted")
  await expect(button(page, /^Online card/)).toHaveCount(0)
  await button(page, "Undo").click()
  await expect(button(page, /^Online card/)).toBeVisible()

  await page.goto("/settings/categories")
  await button(page, "New category").click()
  await field(page, "Name").fill("Pets")
  const smaller = field(page, "Smaller categories inside it")
  await smaller.fill("Vet")
  await smaller.press("Enter")
  await smaller.fill("Pet food")
  await button(page, "Add category").click()
  await said(page, "Pets added")
  await expect(button(page, "Pets Vet, Pet food")).toBeVisible()
  const { accounts, categories } = await readLists(page)
  insertPastBill(state, {
    accountId: accounts.find(({ name }) => name === "Main bank")?.id ?? "",
    categoryId: categories.find(({ name }) => name === "Pets")?.id ?? null,
  })
  await page.reload()
  await button(page, /^Pets/).click()
  await button(page, "Hide this category").click()
  await said(page, "Category hidden. Its entries are kept")
  await button(page, "Pets Hidden").click()
  await button(page, "Show it again").click()
  await expect(button(page, "Pets Vet, Pet food")).toBeVisible()
})

test("every type can be added, used and closed", async ({ page }) => {
  const { types } = insertStartLists(state)
  await page.goto("/settings/types")
  await button(page, "New type").click()
  await field(page, "Name").fill("Gold")
  await choose(page, "Money set aside Yours, but never counted as safe to spend")
  await button(page, "Add type").click()
  await said(page, "Gold added")

  await page.goto("/settings/accounts")
  await fillAccount(page, "Bank account", { Name: "Main bank", "In it now": "0" })
  await button(page, "Add bank account").click()
  await said(page, "Main bank added")
  const asked: Record<string, Record<string, string>> = {
    "Credit card": ofCard,
    Loan: { "Owed now": "0", "Each month": "2,500", "Paid on day": "5" },
  }
  const all = [...types.map(({ name }) => name), "Gold"]
  expect(all).toHaveLength(8)
  for (const type of all) {
    await fillAccount(page, type, { Name: `My ${type}`, ...(asked[type] ?? { "In it now": "0" }) })
    await button(page, new RegExp(`^Add ${type}$`, "i")).click()
    await said(page, `My ${type} added`)
  }
  for (const { id: accountId, name } of (await readLists(page)).accounts) {
    if (name.startsWith("My ")) insertPastBill(state, { accountId })
  }

  await page.reload()
  for (const type of all) {
    await button(page, new RegExp(`^My ${type}`)).click()
    await button(page, "Close this account").click()
    await said(page, `My ${type} closed. Its entries are kept`)
    await expect(button(page, `My ${type} Closed`)).toBeVisible()
  }
})
