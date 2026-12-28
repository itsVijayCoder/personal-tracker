import type { Page } from "@playwright/test"
import { trackedSince, twoMonths } from "../fixtures/two-months"
import { balanceOf, button, field } from "../helpers/add-screen"
import { changeSettings } from "../helpers/database"
import { insertMoney } from "../helpers/lists"
import { expectNothingSideways, look } from "../helpers/look"
import { expect, test } from "../helpers/story"

/* Every account and what is in it, on Christmas Day 2026. */

const state = process.env.E2E_STATE ?? ""
const part = (page: Page, name: string) => page.getByRole("region", { name, exact: true })

test("the accounts, one in front, and all of it over time", async ({ page, isMobile }) => {
  await insertMoney(state, twoMonths)
  await changeSettings(state, { tracking_since: trackedSince })
  await page.goto("/money")
  await page.getByRole("link", { name: "Accounts" }).click()
  await expect(page).toHaveTitle("Accounts · Personal tracker")
  const stack = page.getByRole("group", { name: "Accounts you spend from" })
  await expect(stack.getByRole("button")).toHaveCount(6)
  await expect(stack.getByRole("button", { pressed: true })).toHaveAccessibleName(/^Main bank/)
  await expect(part(page, "Latest here").getByRole("button")).toHaveCount(4)
  await expect(part(page, "This card bill")).toBeHidden()
  await expect(part(page, "Over time").getByRole("table")).toBeAttached()
  await look(page, "accounts-bank")
  await expectNothingSideways(page, isMobile)

  await stack.getByText("Everyday card").click()
  await expect(part(page, "This card bill").getByText("This bill closes")).toBeVisible()
  await expect(part(page, "Latest here").getByRole("button")).toHaveCount(4)
  await look(page, "accounts-card")
  await expectNothingSideways(page, isMobile)

  await page.reload()
  await expect(stack.getByRole("button", { pressed: true })).toHaveAccessibleName(/^Everyday card/)
  await button(page, "Pay bill").click()
  await expect(page.getByRole("dialog", { name: "Add" })).toBeVisible()
})

test("from what a month was paid with to the account itself", async ({ page }) => {
  await insertMoney(state, twoMonths)
  await changeSettings(state, { tracking_since: trackedSince })
  await page.goto("/money")
  await part(page, "How you paid")
    .getByRole("link", { name: /^Home account/ })
    .click()
  const stack = page.getByRole("group", { name: "Accounts you spend from" })
  await expect(stack.getByRole("button", { pressed: true })).toHaveAccessibleName(/^Home account/)
  await expect(part(page, "Latest here").getByRole("button").first()).toBeVisible()
  await page.goBack()
  await expect(part(page, "How you paid")).toBeVisible()
})

test("a balance that is not right, found by its real figure", async ({ page, isMobile }) => {
  await insertMoney(state, twoMonths)
  await changeSettings(state, { tracking_since: trackedSince })
  await page.goto("/money/accounts")
  await button(page, "Adjust").click()
  const bank = page.getByRole("dialog", { name: "What does Main bank show?" })
  const bill = bank.getByRole("radiogroup", { name: "Online card bill" })
  await expect(bill.getByRole("radio", { name: "No" })).toBeChecked()
  await look(page, "check-bank")
  await expectNothingSideways(page, isMobile)

  const rupees = async (after: string) => {
    const found = new RegExp(`${after}₹([\\d,]+)`).exec((await bank.textContent()) ?? "")
    return Number(found?.[1]?.replaceAll(",", ""))
  }
  const before = await rupees("The app thinks ")
  const owed = await rupees("Online card bill")
  await field(page, "Amount").fill(String(before - owed - 260))
  await expect(bill.getByRole("radio", { checked: true })).toHaveCount(0)
  await button(page, "Save amount").click()
  await expect(bank.getByText("Say yes or no.")).toBeVisible()
  await look(page, "check-bank-asked")
  await expectNothingSideways(page, isMobile)
  await bill.getByRole("radio", { name: "Yes" }).click()
  await expect(bank.getByText("₹260 less than the app thought.")).toBeVisible()
  await button(page, "Save amount").click()
  await expect(bank).toBeHidden()
  await expect(page.getByText(/^Main bank updated to ₹/)).toBeVisible()
  expect(await balanceOf(page, "Main bank")).toBe((before - owed - 260) * 100)
  expect(await balanceOf(page, "Online card")).toBeLessThan(0)

  await page.getByRole("group", { name: "Accounts you spend from" }).getByText("Cash").click()
  await button(page, "Count it").click()
  await expect(page.getByRole("dialog", { name: "How much cash do you have?" })).toBeVisible()
  await look(page, "check-cash")
})

test("one account and one category, from where they are named", async ({ page, isMobile }) => {
  await insertMoney(state, twoMonths)
  await changeSettings(state, { tracking_since: trackedSince })
  await page.goto("/money/accounts")
  const stack = page.getByRole("group", { name: "Accounts you spend from" })
  await expect(stack.getByRole("button", { pressed: true })).toHaveAccessibleName(/^Main bank/)
  await part(page, "Latest here").getByRole("link", { name: "All of Main bank" }).click()
  await expect(page).toHaveTitle("Main bank · Personal tracker")
  await expect(part(page, "Six months").getByRole("table")).toBeAttached()
  await expect(part(page, "Entries").getByRole("listitem")).toHaveCount(6)
  await look(page, "account-bank")
  await expectNothingSideways(page, isMobile)
  await part(page, "Entries")
    .getByRole("button", { name: /^Show all/ })
    .click()
  expect(await part(page, "Entries").getByRole("listitem").count()).toBeGreaterThan(6)
  await page.getByRole("link", { name: "Back" }).click()

  await stack.getByText("Everyday card").click()
  await part(page, "Latest here").getByRole("link", { name: "All of Everyday card" }).click()
  await expect(page).toHaveTitle("Everyday card · Personal tracker")
  await expect(part(page, "This card bill").getByText("This bill closes")).toBeVisible()
  await expect(part(page, "Entries").getByRole("listitem")).toHaveCount(6)
  await look(page, "account-card")
  await expectNothingSideways(page, isMobile)
  await page.getByRole("link", { name: "Back" }).click()

  await part(page, "Savings and loans")
    .getByRole("link", { name: /^Bike loan/ })
    .click()
  await expect(page.getByText(/^Owed now\./)).toBeVisible()
  await expect(part(page, "Six months").getByRole("table")).toBeAttached()
  await look(page, "account-loan")
  await button(page, "Pay").click()
  await expect(page.getByRole("dialog", { name: "Add" })).toBeVisible()

  await page.goto("/money")
  await part(page, "Where it went").getByRole("link", { name: /^Food/ }).click()
  await expect(page).toHaveTitle("Food · Personal tracker")
  await expect(page.getByText("this month", { exact: true })).toBeVisible()
  await expect(part(page, "Entries").getByRole("listitem").first()).toBeVisible()
  await look(page, "category")
  await expectNothingSideways(page, isMobile)
  await page.getByRole("radio", { name: /^November/ }).click()
  await expect(page.getByText("in November", { exact: true })).toBeVisible()
  await button(page, "Edit this category").click()
  await expect(page.getByRole("dialog", { name: "Edit category" })).toBeVisible()
})
