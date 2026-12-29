import type { Page } from "@playwright/test"
import { trackedSince, twoMonths } from "../fixtures/two-months"
import { button } from "../helpers/add-screen"
import { changeSettings } from "../helpers/database"
import { insertMoney } from "../helpers/lists"
import { expectNothingSideways, look } from "../helpers/look"
import { expect, test } from "../helpers/story"

/* What the money is for and what is planned, on Christmas Day 2026. */

const state = process.env.E2E_STATE ?? ""
const part = (page: Page, name: string) => page.getByRole("region", { name, exact: true })

async function openPlan(page: Page, cushion: number) {
  await insertMoney(state, twoMonths)
  await changeSettings(state, { tracking_since: trackedSince, cushion })
  await page.goto("/money/plan")
  await expect(part(page, "Coming up")).toBeVisible()
}

test("the bar, what comes and what is paid again and again", async ({ page, isMobile }) => {
  await openPlan(page, 5_000_00)
  await expect(page.getByRole("img", { name: /^What your money is for/ })).toBeVisible()
  await expect(part(page, "Subscriptions")).toContainText("Music")
  await look(page, "plan")
  await expectNothingSideways(page, isMobile)

  const comingUp = part(page, "Coming up")
  await comingUp.getByRole("button", { name: /^Show all/ }).click()
  await comingUp.getByRole("button", { name: /Rent/ }).click()
  const sheet = page.getByRole("dialog", { name: "Rent" })
  await expect(sheet).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(sheet).toHaveCount(0)
  await expect(comingUp.getByRole("button", { name: /Rent/ })).toBeFocused()

  await page.getByRole("link", { name: "Everything that repeats" }).click()
  await expect(part(page, "Salary and other income")).toBeVisible()
  await page.getByRole("link", { name: "Back" }).click()
  await expect(page).toHaveURL(/\/money\/plan$/)
})

test("short of money it says so, and the cushion is the first to go", async ({
  page,
  isMobile,
}) => {
  await openPlan(page, 2_00_000_00)
  await expect(page.getByText(/ short /)).toBeVisible()
  await look(page, "plan-short")
  await expectNothingSideways(page, isMobile)
  await button(page, "Add bill").click()
  await expect(page.getByRole("dialog", { name: "New bill" })).toBeVisible()
})
