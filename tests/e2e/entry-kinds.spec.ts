import { add, balanceOf, button, choice, field, openAdd, type } from "../helpers/add-screen"
import { ageChecks } from "../helpers/database"
import { addAccounts, insertStartLists } from "../helpers/lists"
import { expectNothingSideways, look } from "../helpers/look"
import { expect, test } from "../helpers/story"

/* Transfers, people, refunds and what the app remembers, as somebody sees them. */

const state = process.env.E2E_STATE ?? ""

test.beforeEach(async ({ page }) => {
  await addAccounts(page, await insertStartLists(state))
  await page.goto("/money")
})

test("money moves between accounts and people", async ({ page, isMobile }) => {
  test.slow()
  await ageChecks(state)
  await page.reload()
  await openAdd(page)
  await choice(page, "Transfer").click()
  await look(page, "transfer")
  await expectNothingSideways(page, isMobile)
  await button(page, "Pay Everyday card").click()
  await look(page, "transfer-pay-card")

  await button(page, /^To/).click()
  await look(page, "transfer-to-open")
  await button(page, "New person").click()
  await field(page, "Their name").fill("Ravi")
  await look(page, "transfer-new-person")
  await expectNothingSideways(page, isMobile)
  await field(page, "Their name").press("Enter")
  await expect(button(page, /^To Ravi/)).toBeVisible()
  await look(page, "transfer-lend")
  await button(page, /^Save ₹/).click()
  await expect(add(page)).toBeHidden()
  expect(await balanceOf(page, "Ravi")).toBeGreaterThan(0)

  await openAdd(page)
  await type(page, "900")
  await choice(page, "Food").click()
  await button(page, /^Repeat, payback/).click()
  await look(page, "payback-open")
  await expectNothingSideways(page, isMobile)
  await page.getByRole("switch", { name: "Someone will pay me back" }).click()
  await look(page, "payback-who")
  await button(page, "Ravi").click()
  await look(page, "payback")
})

test("a refund goes back, and what is bought often is one tap away", async ({ page, isMobile }) => {
  test.slow()
  await ageChecks(state)
  await page.reload()
  for (const [amount, note, category] of [
    ["220", "Lunch", "Food"],
    ["30", "Tea", "Food"],
    ["649", "Films", "Fun"],
  ] as const) {
    await openAdd(page)
    await type(page, amount)
    await field(page, "Note").fill(note)
    await choice(page, category).click()
    await button(page, `Save ₹${amount}`).click()
    await expect(add(page)).toBeHidden()
  }
  await openAdd(page)
  await expect(button(page, "Lunch ₹220")).toBeVisible()
  // What was saved last is still fading away.
  await expect(button(page, "Undo")).toBeHidden()
  await look(page, "again")
  await expectNothingSideways(page, isMobile)

  await choice(page, "Income").click()
  await type(page, "570")
  await choice(page, "Refund").click()
  await look(page, "refund")
  await expectNothingSideways(page, isMobile)
  await button(page, "Shopping").click()
  await look(page, "refund-filled")
})

test("an account that was checked today is asked about", async ({ page, isMobile }) => {
  test.slow()
  await ageChecks(state, "hour")
  await page.reload()
  await openAdd(page)
  await type(page, "100")
  await choice(page, "Food").click()
  await expect(page.getByText("Was this before you checked?")).toBeVisible()
  await look(page, "checked-today")
  await expectNothingSideways(page, isMobile)
  await choice(page, "Transfer").click()
  await button(page, "Take out cash").click()
  await expect(page.getByText("Was this before you checked?")).toHaveCount(2)
  await look(page, "checked-today-both")
  await expectNothingSideways(page, isMobile)
  await expect(button(page, "Save ₹100")).toBeInViewport({ ratio: 1 })
})
