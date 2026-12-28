import type { Page } from "@playwright/test"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  startCategories,
  startTypes,
} from "../fixtures/lists"
import { add, balanceOf, button, field } from "../helpers/add-screen"
import { insertMoney } from "../helpers/lists"
import { expectNothingSideways, look } from "../helpers/look"
import { expect, test } from "../helpers/story"

/*
 * Christmas Day 2026. Two incomes are late, and the bill of the everyday card from the 20th was not
 * compared yet.
 */

const state = process.env.E2E_STATE ?? ""
const stack = (page: Page) => page.getByRole("region", { name: "Decisions" })
const top = (page: Page) => stack(page).getByRole("article")
const topIs = (page: Page, title: string) =>
  expect(top(page).getByRole("heading")).toHaveText(title)

const income = (name: string, rupees: number, startsOn: "2026-12-23" | "2026-12-24") =>
  itemRow(name, {
    ...{ entryKind: "in", label: "income", amount: rupees * 100, startsOn },
    ...{ rule: { repeats: "once" }, categoryId: categoryOf("Salary").id },
  })

test.beforeEach(async ({ page }) => {
  await insertMoney(state, {
    accountTypes: startTypes,
    categories: startCategories,
    accounts: [
      accountRow("Main bank", { colour: "blue" }),
      cardRow("Everyday card", { position: 1 }),
    ],
    balanceChecks: [
      checkRow("Main bank", 31_221_00),
      checkRow("Everyday card", -1_801_00, { date: "2026-12-10" }),
    ],
    transactions: [
      entryRow("Shoes", {
        ...{ accountId: idOf("Everyday card"), amount: 640_00, note: "Shoes", date: "2026-12-18" },
      }),
    ],
    items: [income("Course fee back", 3_000, "2026-12-23"), income("Salary", 85_000, "2026-12-24")],
  })
  await page.goto("/")
  await topIs(page, "Course fee back was due 2 days ago")
})

/** A finger on the page. It takes 16 ms for each step and rests before it is lifted. */
async function swipe(page: Page, from: { x: number; y: number }, dx: number, dy = 0) {
  const session = await page.context().newCDPSession(page)
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", part?: number) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: part === undefined ? [] : [{ x: from.x + dx * part, y: from.y + dy * part }],
    })
  await touch("touchStart", 0)
  for (let step = 1; step <= 10; step++) {
    await touch("touchMove", step / 10)
    await page.waitForTimeout(16)
  }
  await page.waitForTimeout(100)
  await touch("touchEnd")
  await session.detach()
}
async function onCard(page: Page) {
  const box = await top(page).boundingBox()
  if (box === null) throw new Error("no card")
  return { x: box.x + box.width / 2, y: box.y + 70 }
}

test("three questions, each with its answer", async ({ page, isMobile }) => {
  await expect(top(page)).toContainText("3 decisions")
  await look(page, "home-decisions")
  await expectNothingSideways(page, isMobile)

  await button(page, "Not yet").click()
  await topIs(page, "Salary was due yesterday")
  await expect(page.getByText("Asks again tomorrow")).toBeVisible()
  await button(page, "Undo").click()
  await topIs(page, "Course fee back was due 2 days ago")
  await button(page, "Not yet").click()

  await topIs(page, "Salary was due yesterday")
  await button(page, "It arrived").click()
  await expect(field(page, "Amount")).toHaveText("₹85,000")
  await look(page, "it-arrived")
  await button(page, "Save ₹85,000").click()
  await expect(add(page)).toBeHidden()
  await topIs(page, "Everyday card bill is ready")
  expect(await balanceOf(page, "Main bank")).toBe(1_16_221_00)

  await expect(top(page)).toContainText("Last one")
  await button(page, "Enter the amount").click()
  await field(page, "Amount on your statement").fill("1801")
  await page.getByRole("checkbox", { name: "Shoes, 18 Dec, ₹640" }).click()
  await look(page, "on-this-bill")
  await expectNothingSideways(page, isMobile)
  await button(page, "Save").click()
  await expect(stack(page).getByText("Nothing needs you")).toBeVisible()
  await look(page, "home-nothing")
  // The shoes are owed all the same.
  expect(await balanceOf(page, "Everyday card")).toBe(-2_441_00)
  await page.reload()
  await expect(stack(page).getByText("Nothing needs you")).toBeVisible()
})

test("a swipe is an answer, and one that is about something else is none", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "a finger is on a phone")
  const slider = page.getByRole("slider")
  const line = await slider.boundingBox()
  if (line === null) throw new Error("no horizon")
  const title = "Course fee back was due 2 days ago"

  // On the horizon it looks ahead, and the page has no room for a card then.
  await swipe(page, { x: line.x + 40, y: line.y + 80 }, 200)
  await expect(slider).not.toHaveAttribute("aria-valuenow", "0")
  await button(page, "Back to today").click()
  await topIs(page, title)

  // Up and down is about the page, wherever the finger goes after that.
  await swipe(page, await onCard(page), 60, -200)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(50)
  await topIs(page, title)
  await page.evaluate(() => {
    window.scrollTo(0, 0)
  })

  // To the right it asks for the amount first, so the card stays.
  await swipe(page, await onCard(page), 170)
  await expect(field(page, "Amount")).toHaveText("₹3,000")
  await page.keyboard.press("Escape")
  await expect(add(page)).toBeHidden()
  await topIs(page, title)
  await swipe(page, await onCard(page), -170)
  await topIs(page, "Salary was due yesterday")
  await expect(page.getByText("Asks again tomorrow")).toBeVisible()
})
