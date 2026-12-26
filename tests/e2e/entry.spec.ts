import type { Page } from "@playwright/test"
import { ageChecks } from "../helpers/database"
import { addAccounts, insertStartLists, readLists } from "../helpers/lists"
import { expectNothingSideways, look } from "../helpers/look"
import { expect, test } from "../helpers/story"

const state = process.env.E2E_STATE ?? ""
const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", typeof name === "string" ? { name, exact: true } : { name })
const category = (page: Page, name: string) => page.getByRole("radio", { name, exact: true })
const field = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true })
const add = (page: Page) => page.getByRole("dialog", { name: "Add", exact: true })
const type = async (page: Page, keys: string) => {
  for (const key of keys) await button(page, key).click()
}
const openAdd = async (page: Page) => {
  await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Add" }).click()
  await expect(field(page, "Amount")).toBeVisible()
}
const balanceOf = async (page: Page, name: string) =>
  (await readLists(page)).accounts.find((account) => account.name === name)?.balance

test.beforeEach(async ({ page }) => {
  await addAccounts(page, insertStartLists(state))
  ageChecks(state)
  await page.goto("/money")
})

test("lunch for ₹570 is +, 5, 7, 0, Food and Save", async ({ page }) => {
  await openAdd(page)
  await type(page, "570")
  await category(page, "Food").click()
  await button(page, "Save ₹570").click()
  await expect(add(page)).toBeHidden()
  await expect(page.getByText("₹570 saved to Food")).toBeVisible()
  // Nothing was chosen, so the first account it can be paid from has paid it.
  expect(await balanceOf(page, "Main bank")).toBe(30_651_00)

  await button(page, "Undo").click()
  await expect.poll(() => balanceOf(page, "Main bank")).toBe(31_221_00)
})

test("the same with the keys of a computer", async ({ page }) => {
  await openAdd(page)
  await expect(field(page, "Amount")).toBeFocused()
  await page.keyboard.type("570")
  await page.keyboard.press("Tab")
  await page.keyboard.type("lunch")
  await expect(category(page, "Food")).toBeChecked()
  await page.keyboard.press("Enter")
  await expect(field(page, "Amount")).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(add(page)).toBeHidden()
  expect(await balanceOf(page, "Main bank")).toBe(30_651_00)
})

test("everybody can add money, by day and by night, with large text", async ({
  page,
  isMobile,
}) => {
  test.slow()
  await look(page, "money")
  await openAdd(page)
  await look(page, "rest")
  await expectNothingSideways(page, isMobile)
  await type(page, "570")
  await field(page, "Note").fill("Lunch")
  await field(page, "Note").press("Enter")
  await look(page, "filled")
  await expectNothingSideways(page, isMobile)

  await button(page, "Add a smaller category").click()
  await field(page, "Smaller category").fill("Lunch")
  await look(page, "new-smaller")
  await expectNothingSideways(page, isMobile)
  await field(page, "Smaller category").press("Enter")
  await expect(button(page, "Lunch").or(category(page, "Lunch"))).toBeVisible()
  await look(page, "filled-smaller")

  await button(page, /^Paid with/).click()
  await look(page, "accounts-open")
  await expectNothingSideways(page, isMobile)
  await button(page, /^Paid with/).click()
  await button(page, /^When/).click()
  await look(page, "date-open")
  await expectNothingSideways(page, isMobile)
  await button(page, /^When/).click()

  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog", { name: "Throw this entry away?" })).toBeVisible()
  await look(page, "throw-away")
  await button(page, "Keep writing").click()

  await page.keyboard.type("+120")
  await look(page, "sum")
  await expectNothingSideways(page, isMobile)
  await page.getByRole("radio", { name: "Income", exact: true }).click()
  await look(page, "income")
  await expectNothingSideways(page, isMobile)
})

test("Save is in sight on every screen, and in reach with large text", async ({
  page,
  isMobile,
}) => {
  await openAdd(page)
  await type(page, "570")
  await category(page, "Food").click()
  const save = button(page, "Save ₹570")
  const sizes = isMobile
    ? [
        [390, 844],
        [390, 664],
        [360, 640],
        [320, 568],
      ]
    : [
        [1100, 800],
        [900, 700],
        [1366, 650],
      ]
  for (const [width = 0, height = 0] of sizes) {
    await page.setViewportSize({ width, height })
    await expect(save, `at ${width} x ${height}`).toBeInViewport({ ratio: 1 })
  }

  // With large text, and in what the keyboard of a phone leaves, it may take a scroll.
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%"
  })
  for (const [width = 0, height = 0] of [...sizes, isMobile ? [390, 400] : [900, 400]]) {
    await page.setViewportSize({ width, height })
    await save.scrollIntoViewIfNeeded()
    await expect(save, `at ${width} x ${height} with large text`).toBeInViewport({ ratio: 1 })
    await field(page, "Amount").scrollIntoViewIfNeeded()
    await expect(field(page, "Amount")).toBeInViewport({ ratio: 1 })
  }
})
