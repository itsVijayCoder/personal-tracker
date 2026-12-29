import type { Locator, Page } from "@playwright/test"
import { itemRow } from "../fixtures/lists"
import { trackedSince, twoMonths } from "../fixtures/two-months"
import { add, balanceOf, button, field, openAdd, type } from "../helpers/add-screen"
import { changeSettings } from "../helpers/database"
import { insertMoney } from "../helpers/lists"
import { look } from "../helpers/look"
import { expect, test } from "../helpers/story"

/*
 * What an owner does in the first days, without being told how. Each task begins on Home and is
 * done by looking for words. An address, a name that only a screen reader hears, or a place that
 * has to be known is of no help here.
 */

const state = process.env.E2E_STATE ?? ""

test.beforeEach(async ({ page }) => {
  await insertMoney(state, {
    ...twoMonths,
    items: [
      ...twoMonths.items,
      itemRow("Internet", { amount: 999_00, startsOn: "2026-12-28" }),
      itemRow("Course fee", {
        amount: 8_500_00,
        startsOn: "2026-12-29",
        rule: { repeats: "once" },
      }),
    ],
  })
  await changeSettings(state, { tracking_since: trackedSince })
  await page.goto("/")
})

/** Presses what says these words, as far as somebody can read them. */
async function press(within: Page | Locator, words: string | RegExp) {
  const all = within
    .getByRole("button")
    .or(within.getByRole("link"))
    .or(within.getByRole("radio"))
    .filter({ hasText: words, visible: true })
  await expect(all.first()).toBeVisible()
  await all.first().click()
}
/** The cards of the wallet lie on each other, so a finger goes to the name of one. */
const openCard = (page: Page, name: string) =>
  page.locator("[data-slot=wallet-name]").filter({ hasText: name }).click()
/** The words are on the screen, wherever they are. */
const reads = (within: Page | Locator, words: string | RegExp) =>
  expect(within.getByText(words).filter({ visible: true }).first()).toBeVisible()

const part = (page: Page, name: string | RegExp) => page.getByRole("region", { name })
const sheet = (page: Page) => page.locator("[data-slot=drawer-popup]")
const places = (page: Page) => page.getByRole("navigation", { name: "Main" })

const home = async (page: Page) => {
  await press(places(page), "Home")
  await reads(page, "Coming up")
}
const saved = async (page: Page, words: string | RegExp) => {
  await reads(page, words)
  await expect(add(page)).toBeHidden()
}
const rupees = (words: string) => Number(words.replaceAll(",", ""))
/** The rupees after some words. */
const rupeesIn = async (what: Locator, after = "") => {
  const [, found = ""] = new RegExp(`${after}[^₹]*₹([\\d,]+)`).exec(await what.innerText()) ?? []
  return rupees(found)
}

test("the first days, by the words on the screen alone", async ({ page }) => {
  test.slow()

  await test.step("add yesterday's lunch", async () => {
    await openAdd(page)
    await type(page, "180")
    await press(add(page), "Food")
    await press(add(page), "When")
    await press(add(page), "Thu 24")
    await press(add(page), "Save ₹180")
    await saved(page, "₹180 saved to Food")
  })

  await test.step("see why safe to spend is what it is", async () => {
    await home(page)
    await press(page, "How?")
    await reads(sheet(page), "Bills up to Tue, 29 Dec")
    await reads(sheet(page), "Your cushion")
    await press(sheet(page), "Got it")
  })

  await test.step("add lunch of 250 paid in cash", async () => {
    const before = (await balanceOf(page, "Cash")) ?? 0
    await openAdd(page)
    await type(page, "250")
    await press(add(page), "Food")
    await press(add(page), "Paid with")
    await press(add(page), "Cash")
    await press(add(page), "Save ₹250")
    await saved(page, "₹250 saved to Food")
    expect(await balanceOf(page, "Cash")).toBe(before - 250_00)
  })

  await test.step("add a new category while adding something", async () => {
    await home(page)
    await openAdd(page)
    await type(page, "640")
    await press(add(page), "New")
    const category = page.getByRole("dialog", { name: "New category" })
    await category.getByLabel("Name").fill("Pets")
    await press(category, "Add category")
    await expect(category).toBeHidden()
    await press(add(page), "Save ₹640")
    await saved(page, "₹640 saved to Pets")
  })

  await test.step("add a second credit card", async () => {
    await home(page)
    await press(places(page), "Money")
    await press(page, "Accounts")
    await press(page, "Add account")
    const account = page.getByRole("dialog", { name: "New account" })
    await press(account, "Credit card")
    await account.getByLabel("Name").fill("Travel card")
    await account.getByLabel("Owed now").fill("0")
    await account.getByLabel("Bill closes on day").fill("20")
    await account.getByLabel("Paid on day").fill("8")
    await press(account, "Main bank")
    await press(account, "Add credit card")
    await reads(page, "Travel card added")
  })

  await test.step("record paying a card bill", async () => {
    await home(page)
    await press(places(page), "Money")
    await press(page, "Accounts")
    await openCard(page, "Online card")
    await press(page, "Pay bill")
    // Last month the app took a payment for granted. It asks whether this is that one.
    await reads(add(page), "This pays the bill of Online card")
    await press(add(page), /^No$/)
    await press(add(page), /^Save ₹/)
    await expect(add(page)).toBeHidden()
    await reads(page, /Online card/)
  })

  await test.step("find how much went on food this month", async () => {
    await home(page)
    await press(places(page), "Money")
    await press(part(page, "Where it went"), "Food")
    await reads(page, "this month")
    await reads(page, "Food")
    await look(page, "first-days-food")
  })

  await test.step("see how much was paid in cash", async () => {
    await home(page)
    await press(places(page), "Money")
    await reads(part(page, "How you paid"), "Cash")
    const cash = part(page, "How you paid").getByRole("link").filter({ hasText: "Cash" })
    expect(await rupeesIn(cash, "now")).toBeGreaterThanOrEqual(250)
  })

  await test.step("correct a wrong entry", async () => {
    await home(page)
    await press(places(page), "Money")
    await press(page, "All entries")
    await press(page, "Pets")
    const change = page.getByRole("dialog", { name: "Change entry" })
    await expect(field(page, "Amount")).toHaveText("₹640")
    await button(page, "Delete last").click()
    await type(page, "5")
    await press(change, "Save changes")
    await expect(change).toBeHidden()
    await reads(page, "₹645")
  })

  await test.step("add a subscription of 250", async () => {
    await home(page)
    await press(places(page), "Money")
    await press(page, "Plan")
    await press(page, "Bills and subscriptions")
    await press(page, "Add subscription")
    const item = page.getByRole("dialog", { name: "New subscription" })
    await item.getByLabel("Name").fill("Films")
    await item.getByLabel("Amount").fill("250")
    await press(item, "Add subscription")
    await expect(item).toBeHidden()
    await reads(page, "Films")
    await reads(part(page, "Subscriptions"), "₹250")
  })

  await test.step("find the biggest bill before payday", async () => {
    await home(page)
    // Every bill has its amount beside it, and payday is among them.
    const due = await part(page, "Coming up").innerText()
    const before = due.slice(0, due.indexOf("Salary"))
    const amounts = [...before.matchAll(/₹([\d,]+)/g)].map(([, one = ""]) => rupees(one))
    expect(Math.max(...amounts)).toBe(8_500)
    expect(before).toMatch(/Course fee\s+−₹8,500/)
  })

  await test.step("add the cash that was taken out", async () => {
    await home(page)
    const before = (await balanceOf(page, "Cash")) ?? 0
    await press(places(page), "Money")
    await press(page, "Accounts")
    await press(page, "Did you take cash out?")
    // It fills in what is missing. More was taken out.
    await expect(field(page, "Amount")).toHaveText("₹730")
    for (let digit = 0; digit < 3; digit++) await button(page, "Delete last").click()
    await type(page, "2000")
    await press(add(page), "Save ₹2,000")
    await expect(add(page)).toBeHidden()
    expect(await balanceOf(page, "Cash")).toBe(before + 2_000_00)
  })

  await test.step("count the cash, and find a mistake", async () => {
    await home(page)
    const right = ((await balanceOf(page, "Cash")) ?? 0) / 100
    // Tea for 20 went in as 200.
    await openAdd(page)
    await type(page, "200")
    await press(add(page), "Food")
    await field(page, "Note").fill("Tea")
    await press(add(page), "Paid with")
    await press(add(page), "Cash")
    await press(add(page), "Save ₹200")
    await saved(page, "₹200 saved to Food")

    await press(places(page), "Money")
    await press(page, "Accounts")
    await openCard(page, "Cash")
    await press(page, "Count it")
    await field(page, "Amount").fill(String(right - 20))
    await reads(sheet(page), "₹180 more than the app thought. Saving uses your figure.")
    await look(page, "first-days-count")
    await page.keyboard.press("Escape")

    // The last entries are right below. The tea is one of them.
    await press(part(page, "Latest here"), "Tea")
    await button(page, "Delete last").click()
    await press(page, "Save changes")
    await expect(page.getByRole("dialog", { name: "Change entry" })).toBeHidden()

    await press(page, "Count it")
    await field(page, "Amount").fill(String(right - 20))
    await reads(sheet(page), "They match.")
    await press(sheet(page), "Save amount")
    await reads(page, /^Cash updated to ₹/)
    expect(await balanceOf(page, "Cash")).toBe((right - 20) * 100)
  })
})
