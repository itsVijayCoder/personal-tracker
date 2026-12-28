import type { Page } from "@playwright/test"
import { trackedSince, twoMonths } from "../fixtures/two-months"
import { button } from "../helpers/add-screen"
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
