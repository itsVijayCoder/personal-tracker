import type { Page } from "@playwright/test"
import {
  accountRow,
  categoryOf,
  checkRow,
  itemRow,
  startCategories,
  startTypes,
} from "../fixtures/lists"
import { ageChecks } from "../helpers/database"
import { button, choice, openAdd, type } from "../helpers/add-screen"
import { addAccounts, addItem, insertMoney, insertStartLists, readLists } from "../helpers/lists"
import { expectNothingSideways, look } from "../helpers/look"
import { expect, test } from "../helpers/story"

/* What is safe to spend, and the thirty days ahead, on Christmas Day 2026, a Friday. */

const state = process.env.E2E_STATE ?? ""
const slider = (page: Page) => page.getByRole("slider")
const part = (page: Page, name: string) => page.getByRole("region", { name })

interface Planned {
  name: string
  rupees: number
  on: `${number}-${number}-${number}`
  from?: string
}

/** Ravi's accounts, his salary on Thursday, and what he has to pay. */
async function plan(page: Page, bills: readonly Planned[]) {
  await addAccounts(page, await insertStartLists(state))
  const { accounts, categories } = await readLists(page)
  const idOf = (list: readonly { id: string; name: string }[], name: string) =>
    list.find((one) => one.name === name)?.id ?? ""
  const nothing = { toAccountId: null, trialEnds: null }
  const often = { cancelUrl: null, tracksUse: false }
  await addItem(page, {
    ...{ ...nothing, ...often, entryKind: "in", label: "income", name: "Salary" },
    ...{ amount: 85_000_00, isMainIncome: true, startsOn: "2026-12-31" },
    accountId: idOf(accounts, "Main bank"),
    categoryId: idOf(categories, "Salary"),
    rule: { repeats: "month", every: 1, day: 31 },
  })
  for (const { name, rupees, on, from = "Main bank" } of bills) {
    await addItem(page, {
      ...{ ...nothing, ...often, entryKind: "out", label: "bill", isMainIncome: false },
      ...{ name, amount: rupees * 100, startsOn: on, rule: { repeats: "once" } },
      accountId: idOf(accounts, from),
      categoryId: idOf(categories, "Bills"),
    })
  }
  await ageChecks(state)
  await page.goto("/")
  await expect(slider(page)).toBeVisible()
  await expect(part(page, "Coming up")).toBeVisible()
}

const usual: readonly Planned[] = [
  { name: "Internet", rupees: 999, on: "2026-12-26" },
  { name: "Course fee", rupees: 8_500, on: "2026-12-27" },
  { name: "Music", rupees: 119, on: "2026-12-27", from: "Online card" },
  { name: "Phone", rupees: 299, on: "2026-12-29" },
  { name: "Rent", rupees: 22_000, on: "2027-01-05" },
  { name: "Gym", rupees: 1_500, on: "2027-01-12" },
]

test("Home at rest and on a day ahead", async ({ page, isMobile }) => {
  await plan(page, usual)
  // 32,861 in the accounts, 9,798 to pay, 3,080 owed on the cards, and the cushion.
  await expect(page.getByText("until payday, about ₹1,663 a day")).toBeVisible()
  await expect(slider(page)).toHaveAttribute("aria-valuetext", "Today, ₹9,983 safe to spend")
  await expect(part(page, "Coming up").getByRole("listitem")).toHaveCount(3)
  // Where there is room, only the questions stand on the left.
  const leftOf = async (name: string) => (await part(page, name).boundingBox())?.x ?? 0
  const glance = await leftOf("At a glance")
  expect(await leftOf("Coming up")).toBe(glance)
  if (!isMobile) expect(await leftOf("Decisions")).toBeLessThan(glance - 100)
  await look(page, "home")
  await expectNothingSideways(page, isMobile)

  await button(page, "Safe to spend How?").click()
  const how = page.getByRole("dialog", { name: "How this is worked out" })
  await expect(how.getByText("Owed on Online card")).toBeVisible()
  await look(page, "how")
  await expectNothingSideways(page, isMobile)
  await button(page, "Got it").click()
  await expect(how).toBeHidden()

  for (let day = 0; day < 6; day++) await slider(page).press("ArrowRight")
  await expect(page.getByText("Payday", { exact: true })).toBeVisible()
  await expect(part(page, "Thursday 31 Dec").getByRole("link")).toHaveCount(1)
  await look(page, "home-day-6")
  await expectNothingSideways(page, isMobile)
  await button(page, "Back to today").click()
  await expect(part(page, "Coming up")).toBeVisible()

  await openAdd(page)
  await type(page, "260")
  await choice(page, "Food").click()
  // The figure is there before the answer, and has to be the same once Home was read again.
  const again = page.waitForResponse(/\/api\/home$/)
  await button(page, "Save ₹260").click()
  await again
  await expect(part(page, "Added today").getByRole("link")).toHaveText(/Food\s*₹260/)
  await expect(page.getByText("until payday, about ₹1,620 a day")).toBeVisible()
  await look(page, "home-added")
})

test("a week that is tight, and one that is short", async ({ page }) => {
  await plan(page, [{ name: "Course fee", rupees: 19_000, on: "2026-12-29" }])
  await expect(page.getByText("until payday, about ₹150 a day")).toBeVisible()
  await look(page, "home-tight")
  const { accounts, categories } = await readLists(page)
  await addItem(page, {
    ...{
      entryKind: "out",
      label: "bill",
      name: "Repair",
      amount: 4_000_00,
      rule: { repeats: "once" },
    },
    ...{ startsOn: "2026-12-29", isMainIncome: false, trialEnds: null },
    ...{ toAccountId: null, cancelUrl: null, tracksUse: false },
    accountId: accounts.find(({ name }) => name === "Main bank")?.id ?? "",
    categoryId: categories.find(({ name }) => name === "House")?.id ?? "",
  })
  await page.reload()
  await expect(page.getByText(/^₹3,100 short on Tuesday/)).toBeVisible()
  await look(page, "home-short")
})

test("nothing overlaps with ten digits and text at 200%", async ({ page, isMobile }) => {
  await insertMoney(state, {
    accountTypes: startTypes,
    categories: startCategories,
    accounts: [accountRow("Main bank")],
    balanceChecks: [checkRow("Main bank", -4_99_99_99_999_00)],
    items: [
      itemRow("Salary", {
        ...{ entryKind: "in", label: "income", amount: 85_000_00, isMainIncome: true },
        ...{ startsOn: "2026-12-31", categoryId: categoryOf("Salary").id },
        rule: { repeats: "month", every: 1, day: 31 },
      }),
    ],
  })
  await page.goto("/")
  await expect(slider(page)).toBeVisible()
  for (let day = 0; day < 3; day++) await slider(page).press("ArrowRight")
  for (const width of isMobile ? [360, 390] : [900, 1100]) {
    for (const text of ["100%", "200%"]) {
      await page.setViewportSize({ width, height: 844 })
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = size
      }, text)
      const words = [
        page.locator("p", { hasText: /^Monday 28 Dec$/ }),
        page.locator("p", { hasText: /^−₹[45],\d\d,\d\d,\d\d,\d{3}$/ }),
        page.locator("p", { hasText: /^balance that day/ }),
        ...(isMobile ? [button(page, "More")] : []),
      ]
      const boxes = await Promise.all(words.map((one) => one.boundingBox()))
      const all = boxes.flatMap((box) => box ?? [])
      expect(all).toHaveLength(words.length)
      all.forEach((one, at) => {
        expect(one.x + one.width).toBeLessThanOrEqual(width)
        for (const other of all.slice(at + 1)) {
          const isApart =
            one.x + one.width <= other.x ||
            other.x + other.width <= one.x ||
            one.y + one.height <= other.y ||
            other.y + other.height <= one.y
          expect(isApart, `${JSON.stringify([one, other])} at ${width}, ${text}`).toBe(true)
        }
      })
    }
  }
})
