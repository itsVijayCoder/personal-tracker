import { add, balanceOf, button, choice, field, openAdd, type } from "../helpers/add-screen"
import { ageChecks } from "../helpers/database"
import { addAccounts, insertStartLists } from "../helpers/lists"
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
