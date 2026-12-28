import type { Page } from "@playwright/test"
import { xOf } from "../../src/components/patterns/horizon-line"
import { moneyContracts } from "../../src/modules/money/domain"
import { add, balanceOf, button, choice, field, openAdd, type } from "../helpers/add-screen"
import { letAWeekPass } from "../helpers/database"
import { swipe } from "../helpers/finger"
import { look } from "../helpers/look"
import { becomeOwner, expectTitle } from "../helpers/set-up"
import { expect, test } from "../helpers/story"

/*
 * The story of this milestone: from an empty app to its first answers. It starts on Christmas Day
 * 2026, six days before the salary. Every figure is in rupees and is added up here.
 */

test.use({ stage: "nobody" })

const state = process.env.E2E_STATE ?? ""
const has = { bank: 60_000, cash: 2_000 }
const owed = 5_000
const cushion = 10_000
const salary = 80_000
const bills = { internet: 999, films: 649, rent: 22_000 }

const inRupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`
const slider = (page: Page) => page.getByRole("slider")
const stack = (page: Page) => page.getByRole("region", { name: "Decisions" })
const question = (page: Page) => stack(page).getByRole("article").getByRole("heading")
/** The message with Undo is a dialog too, for those who do not see it. */
const sheetOf = (page: Page) => page.locator("[data-slot=drawer-popup]")
const press = (page: Page, name: string | RegExp) => button(page, name).click()

/** The figure of today is this one, wherever it is told. */
async function expectSafe(page: Page, amount: number, below: string) {
  const figure = inRupees(amount)
  await expect(slider(page)).toHaveAttribute("aria-valuetext", `Today, ${figure} safe to spend`)
  await expect(page.getByText(below, { exact: true })).toBeVisible()
  await press(page, "Safe to spend How?")
  const how = page.getByRole("dialog", { name: "How this is worked out" })
  await expect(how.getByText("Safe to spend", { exact: true }).locator("../..")).toContainText(
    figure,
  )
  return {
    how,
    close: async () => {
      await press(page, "Got it")
      await expect(how).toBeHidden()
    },
  }
}

/** Adds something that repeats each month, on the sheet that a step of set-up opens. */
async function repeats(
  page: Page,
  {
    row,
    name,
    amount,
    on,
    save,
  }: Record<"row" | "name" | "on" | "save", string> & { amount: number },
) {
  await press(page, new RegExp(`^${row}`))
  const sheet = sheetOf(page)
  await sheet.getByLabel("Name").fill(name)
  await sheet.getByLabel("Amount").fill(String(amount))
  await sheet.getByLabel(/next on$/).fill(on)
  await press(page, save)
  await expect(sheet).toBeHidden()
  await expect(button(page, new RegExp(`${name} Monthly`))).toBeVisible()
}

async function setUpMoney(page: Page) {
  await page.getByLabel("Name").fill("Main bank")
  await page.getByLabel("In it now").fill(String(has.bank))
  await press(page, "Continue")

  await expectTitle(page, "Anything else?")
  const sheet = sheetOf(page)
  await press(page, "Cash in hand")
  await sheet.getByLabel("Name").fill("Cash")
  await sheet.getByLabel("In it now").fill(String(has.cash))
  await press(page, /^Add cash/)
  await expect(sheet).toBeHidden()
  await press(page, /^Credit card/)
  await sheet.getByLabel("Name").fill("Everyday card")
  await sheet.getByLabel("Owed now").fill(String(owed))
  await sheet.getByLabel("Bill closes on day").fill("26")
  await sheet.getByLabel("Paid on day").fill("14")
  await press(page, "Add credit card")
  await expect(sheet).toBeHidden()
  await press(page, "Continue")

  await expectTitle(page, "Cushion and payday")
  await page.getByLabel("Cushion").fill(String(cushion))
  await repeats(page, {
    ...{ row: "Add your salary", name: "Salary", amount: salary },
    ...{ on: "2026-12-31", save: "Add income" },
  })
  await press(page, "Continue")

  await expectTitle(page, "What do you pay with most?")
  await page.getByRole("radio", { name: /^Main bank/ }).click()
  await press(page, "Continue")

  await expectTitle(page, "Bills and subscriptions")
  await repeats(page, {
    ...{ row: "Add a bill", name: "Internet", amount: bills.internet },
    ...{ on: "2026-12-28", save: "Add bill" },
  })
  await repeats(page, {
    ...{ row: "Add a bill", name: "Rent", amount: bills.rent },
    ...{ on: "2027-01-10", save: "Add bill" },
  })
  await repeats(page, {
    ...{ row: "Add a subscription", name: "Films", amount: bills.films },
    ...{ on: "2026-12-29", save: "Add subscription" },
  })
  await press(page, "Finish")
  await expectTitle(page, "Home")
}

test("from nothing to the first answers", async ({ page, isMobile }) => {
  test.slow()
  await becomeOwner(page)
  await setUpMoney(page)

  // The rent is due after the salary. The card is held back in full.
  const untilPayday = has.bank + has.cash - bills.internet - bills.films - owed - cushion
  const first = await expectSafe(
    page,
    untilPayday,
    `until payday, about ${inRupees(Math.floor(untilPayday / 6))} a day`,
  )
  await expect(first.how.getByText("Until payday on Thursday.")).toBeVisible()
  await look(page, "walk-how")
  await first.close()

  // A drag to payday. It leaves the cards where they are, and shows what is there that day.
  const line = await slider(page).boundingBox()
  if (line === null) throw new Error("no horizon")
  const at = { x: line.x + xOf(0, line, 30), y: line.y + 80 }
  const far = xOf(6, line, 30) - xOf(0, line, 30)
  if (isMobile) await swipe(page, at, far)
  else {
    await page.mouse.move(at.x, at.y)
    await page.mouse.down()
    await page.mouse.move(at.x + far, at.y, { steps: 10 })
    await page.mouse.up()
  }
  await expect(page.getByText("Payday", { exact: true })).toBeVisible()
  const onPayday = has.bank + has.cash - bills.internet - bills.films + salary
  await expect(slider(page)).toHaveAttribute(
    "aria-valuetext",
    `Thursday 31 December, ${inRupees(onPayday)}`,
  )
  await look(page, "walk-payday")
  await press(page, "Back to today")

  // A week later the salary has not come, and the card has a bill. Internet and films were due, and
  // are held back until the scheduled run writes them down, which no story has.
  await letAWeekPass(state)
  await page.reload()
  await expect(question(page)).toHaveText("Salary was due yesterday")
  await expect(stack(page)).toContainText("2 decisions")
  await expect(page.getByText(/^Salary not in yet, covering the next \d+ days$/)).toBeVisible()
  await look(page, "walk-late-salary")

  await press(page, "It arrived")
  await expect(field(page, "Amount")).toHaveText(inRupees(salary))
  await press(page, `Save ${inRupees(salary)}`)
  await expect(add(page)).toBeHidden()
  const bank = has.bank + salary
  expect(await balanceOf(page, "Main bank")).toBe(bank * 100)
  // Now it lasts until 24 January, so both come once more, and the rent too.
  const twice = 2 * (bills.internet + bills.films)
  const safe = bank + has.cash - twice - bills.rent - owed - cushion
  const lasts = (amount: number) => `until payday, about ${inRupees(Math.floor(amount / 30))} a day`
  await (await expectSafe(page, safe, lasts(safe))).close()

  // The bill says the same, which moves nothing. Undo asks again.
  await expect(question(page)).toHaveText("Everyday card bill is ready")
  await expect(stack(page)).toContainText(`${inRupees(owed)}, due on 7 Jan`)
  await press(page, "It matches")
  await expect(stack(page).getByText("Nothing needs you")).toBeVisible()
  await press(page, "Undo")
  await expect(question(page)).toHaveText("Everyday card bill is ready")
  await press(page, "It matches")
  await expect(stack(page).getByText("Nothing needs you")).toBeVisible()
  await (await expectSafe(page, safe, lasts(safe))).close()

  // The figure moves with the tap. The server has not even heard of it.
  let letGo = () => {}
  const held = new Promise<void>((resolve) => {
    letGo = resolve
  })
  await page.route(moneyContracts.saveEntry.path, async (route) => {
    await held
    await route.continue()
  })
  await openAdd(page)
  await type(page, "260")
  await choice(page, "Food").click()
  await press(page, "Save ₹260")
  // The Add screen waits for the answer. Nobody has to wait with it.
  await page.keyboard.press("Escape")
  await expect(add(page)).toBeHidden()
  await (await expectSafe(page, safe - 260, lasts(safe - 260))).close()
  expect(await balanceOf(page, "Main bank")).toBe(bank * 100)
  letGo()
  await expect.poll(() => balanceOf(page, "Main bank")).toBe((bank - 260) * 100)
  await (await expectSafe(page, safe - 260, lasts(safe - 260))).close()
  await look(page, "walk-after")

  await page.reload()
  await (await expectSafe(page, safe - 260, lasts(safe - 260))).close()
  await expect(stack(page).getByText("Nothing needs you")).toBeVisible()
})
