import type { Page } from "@playwright/test"
import { trackedSince, twoMonths } from "../fixtures/two-months"
import { button } from "../helpers/add-screen"
import { changeSettings } from "../helpers/database"
import { insertMoney } from "../helpers/lists"
import { expectNothingSideways, look } from "../helpers/look"
import { expect, test } from "../helpers/story"

/* What came in and where it went, on Christmas Day 2026, with a salary on the last day of a month. */

const state = process.env.E2E_STATE ?? ""
const part = (page: Page, name: string) => page.getByRole("region", { name, exact: true })

test.beforeEach(async ({ page }) => {
  await insertMoney(state, twoMonths)
  await changeSettings(state, { tracking_since: trackedSince })
  await page.goto("/money")
  await page.getByRole("link", { name: "Income", exact: true }).click()
  await expect(part(page, "Where it goes")).toBeVisible()
})

test("this month and the one before, by its bars and with the keys", async ({ page, isMobile }) => {
  await expect(page.getByText("Received this month")).toBeVisible()
  await expect(part(page, "Expected next")).toContainText("Thursday 31 Dec, in 6 days")
  await expect(part(page, "Came in").getByRole("listitem")).toHaveCount(1)
  await look(page, "income")
  await expectNothingSideways(page, isMobile)

  const months = page.getByRole("radiogroup", { name: "Six months" })
  await months.getByRole("radio", { name: /^December/ }).press("ArrowLeft")
  await expect(page.getByText("Received in November")).toBeVisible()
  await expect(months.getByRole("radio", { name: /^November/ })).toBeFocused()
  await expect(page).toHaveURL(/\?month=2026-10-31$/)
  await expect(part(page, "Expected next")).toBeHidden()
  await look(page, "income-before")
  await expectNothingSideways(page, isMobile)
  await page.reload()
  await expect(page.getByText("Received in November")).toBeVisible()
  await button(page, "Month after").click()
  await expect(part(page, "Expected next")).toBeVisible()
})

test("leads to all income", async ({ page }) => {
  await page.getByRole("link", { name: "All income" }).click()
  await expect(page).toHaveURL(/\/money\/entries\?show=in$/)
  await expect(page.getByRole("button", { name: "Income", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  )
})
