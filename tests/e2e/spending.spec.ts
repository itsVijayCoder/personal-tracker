import type { Page } from "@playwright/test"
import { trackedSince, twoMonths } from "../fixtures/two-months"
import { button } from "../helpers/add-screen"
import { changeSettings } from "../helpers/database"
import { swipe } from "../helpers/finger"
import { insertMoney } from "../helpers/lists"
import { expectNothingSideways, look } from "../helpers/look"
import { expect, test } from "../helpers/story"

/* Where the month went, on Christmas Day 2026. The month began with the salary of 30 November. */

const state = process.env.E2E_STATE ?? ""
const slider = (page: Page) => page.getByRole("slider")
const part = (page: Page, name: string) => page.getByRole("region", { name, exact: true })

test.beforeEach(async ({ page }) => {
  await insertMoney(state, twoMonths)
  await changeSettings(state, { tracking_since: trackedSince })
  await page.goto("/money")
  await expect(part(page, "Where it went")).toBeVisible()
})

test("a month, one of its days and the month before", async ({ page, isMobile }) => {
  await expect(page.getByText("30 Nov to 30 Dec")).toBeVisible()
  await expect(part(page, "Today").getByRole("listitem")).toHaveCount(2)
  await expect(part(page, "Against last month")).toBeVisible()
  await look(page, "spending")
  await expectNothingSideways(page, isMobile)

  for (let day = 0; day < 4; day++) await slider(page).press("ArrowLeft")
  await expect(slider(page)).toHaveAttribute("aria-valuetext", /^Tuesday 22 December, ₹/)
  await expect(part(page, "Tuesday 22 Dec").getByRole("listitem")).toHaveCount(1)
  await look(page, "spending-day")
  await expectNothingSideways(page, isMobile)
  await button(page, "Whole month").click()
  await expect(part(page, "Today")).toBeVisible()

  await button(page, "Month before").click()
  await expect(part(page, "Biggest in November").getByRole("listitem")).toHaveCount(0)
  await expect(part(page, "Biggest in November").getByRole("button")).toHaveCount(3)
  await expect(page).toHaveURL(/\?month=2026-10-31$/)
  await look(page, "spending-before")
  await expectNothingSideways(page, isMobile)
  await page.reload()
  await expect(part(page, "Biggest in November")).toBeVisible()
})

test("a finger goes through the days", async ({ page, isMobile }) => {
  test.skip(!isMobile, "a finger is on a phone")
  const box = await slider(page).boundingBox()
  if (box === null) throw new Error("no skyline")
  await swipe(page, { x: box.x + 60, y: box.y + 60 }, 120)
  await expect(slider(page)).toHaveAttribute("aria-valuetext", /December, ₹/)
  await expect(button(page, "Whole month")).toBeVisible()
  await expect(part(page, "Today")).toBeHidden()
})
