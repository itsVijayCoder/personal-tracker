import type { Page } from "@playwright/test"
import { expectNoAxeFindings } from "../helpers/axe"
import {
  accountRow,
  cardRow,
  checkRow,
  itemRow,
  startCategories,
  startTypes,
} from "../fixtures/lists"
import { insertMoney } from "../helpers/lists"
import { pin, type Stage } from "../helpers/signed-in"
import { expect, expectRefusals, test } from "../helpers/story"

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name })
const recovery = "Use a recovery code"

/** What Ravi has by the later steps of set-up. */
const hasAccounts = () =>
  insertMoney(process.env.E2E_STATE ?? "", {
    ...{ accountTypes: startTypes, categories: startCategories },
    accounts: [
      accountRow("Main bank", { colour: "blue" }),
      cardRow("Everyday card", { position: 1 }),
    ],
    balanceChecks: [checkRow("Main bank", 60_000_00), checkRow("Everyday card", -5_000_00)],
    items: [
      itemRow("Salary", {
        ...{ entryKind: "in", label: "income", amount: 80_000_00, isMainIncome: true },
        ...{ startsOn: "2026-12-31", rule: { repeats: "month", every: 1, day: 28 } },
      }),
      itemRow("Rent", { startsOn: "2027-01-05" }),
    ],
  })
const hasLists = () =>
  insertMoney(process.env.E2E_STATE ?? "", {
    ...{ accountTypes: startTypes, categories: startCategories },
  })

/** Every screen under the sky, how to come to it, and where somebody is then. */
const screens: {
  name: string
  /** The page that somebody asks for. Money, if nothing is said. */
  from?: string
  stage: Stage
  at: string
  title: string
  /** What is there already. */
  before?: () => Promise<void>
  open?: (page: Page) => Promise<void>
}[] = [
  { name: "the lock", stage: "locked", at: "/money", title: "Hello again" },
  {
    name: "the MPIN",
    stage: "locked",
    at: "/money",
    title: "Hello again",
    open: (page) => button(page, "Use MPIN").click(),
  },
  { name: "sign-in", stage: "signed out", at: "/sign-in", title: "Welcome back" },
  {
    name: "recovery",
    stage: "signed out",
    at: "/sign-in",
    title: recovery,
    open: (page) => button(page, recovery).click(),
  },
  { name: "set-up, step 1", stage: "nobody", at: "/set-up", title: "Set up your tracker" },
  { name: "set-up, step 2", stage: "without MPIN", at: "/set-up", title: "Choose an MPIN" },
  { name: "set-up, step 3", stage: "without codes", at: "/set-up", title: "Save these codes" },
  {
    name: "set-up, step 4",
    stage: "at accounts",
    at: "/set-up",
    title: "Your bank account",
    before: hasLists,
  },
  {
    name: "set-up, step 4 with accounts",
    stage: "at accounts",
    at: "/set-up",
    title: "Anything else?",
    before: hasAccounts,
  },
  {
    name: "set-up, step 5",
    stage: "at income",
    at: "/set-up",
    title: "Cushion and payday",
    before: hasAccounts,
  },
  {
    name: "set-up, step 6",
    stage: "at usual",
    at: "/set-up",
    title: "What do you pay with most?",
    before: hasAccounts,
  },
  {
    name: "set-up, step 7",
    stage: "at bills",
    at: "/set-up",
    title: "Bills and subscriptions",
    before: hasAccounts,
  },
  {
    name: "another MPIN",
    from: "/settings/mpin",
    stage: "open",
    at: "/settings/mpin",
    title: "Choose an MPIN",
  },
  {
    name: "other codes",
    from: "/settings/codes",
    stage: "open",
    at: "/settings/codes",
    title: "Save these codes",
  },
]

for (const { name, from = "/money", stage, at, title, before, open } of screens) {
  test.describe(name, () => {
    test.use({ stage })

    test("everybody can use it, by day and by night, with large text", async ({
      page,
      isMobile,
    }) => {
      await before?.()
      await page.goto(from)
      await open?.(page)
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title)
      expect(new URL(page.url()).pathname).toBe(at)
      await expect(page).toHaveTitle(`${title} · Personal tracker`)

      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme, reducedMotion: "reduce" })
        await expectNoAxeFindings(page)
        const folder = process.env.PICTURES
        if (folder !== undefined) {
          const file = `${isMobile ? 390 : 1100}-${name.replace(/\W+/g, "-")}-${colorScheme}.png`
          await page.screenshot({ path: `${folder}/${file}` })
        }
      }
      for (const width of isMobile ? [320, 360, 390] : [900, 1100]) {
        for (const text of ["100%", "200%"]) {
          await page.setViewportSize({ width, height: 700 })
          await page.evaluate((size) => {
            document.documentElement.style.fontSize = size
          }, text)
          const wide = await page.evaluate(() => document.documentElement.scrollWidth)
          expect(wide, `at ${width} with text at ${text}`).toBeLessThanOrEqual(width)
        }
      }
    })
  })
}

test.describe("a locked page", () => {
  test.use({ stage: "locked" })

  test("shows no figure anywhere, asks for no data, and offers no field to a password manager", async ({
    page,
  }) => {
    const asked: string[] = []
    page.on("request", (request) => {
      const { pathname } = new URL(request.url())
      if (pathname.startsWith("/api/")) asked.push(pathname)
    })
    await page.goto("/money")
    await button(page, "Use MPIN").click()
    await page.keyboard.type(pin.slice(0, 5))
    await expect(page.getByRole("status")).toContainText("5 of 6")
    expect(await page.evaluate(() => document.documentElement.outerHTML)).not.toContain("₹")
    expect(await page.locator("input, textarea, [contenteditable], form").count()).toBe(0)
    expect(asked.filter((path) => !path.startsWith("/api/access/"))).toEqual([])

    await page.keyboard.type(pin.slice(5))
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Money")
    expect(new URL(page.url()).pathname).toBe("/money")
    await expect(page.locator("#content")).toBeFocused()
  })
})

test("Lock now takes the page and an open sheet away", async ({ page, isMobile }) => {
  await page.goto("/documents")
  if (isMobile) await button(page, "More").click()
  await button(page, /^Lock now/).click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hello again")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.getByText("Documents")).toHaveCount(0)

  // A reload changes nothing: the server has it.
  await page.reload()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hello again")
})

test("a lock in one tab reaches the other with its next request", async ({
  page,
  context,
  problems,
}) => {
  await page.goto("/money")
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Money")
  const other = await context.newPage()
  await other.goto("/health")
  await expect(other.getByRole("heading", { level: 1 })).toHaveText("Health")
  await page.bringToFront()
  await page.evaluate(() =>
    fetch("/api/access/lock", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }),
  )
  await other.bringToFront()
  // What the browser says when somebody turns to a tab.
  await other.evaluate(() => {
    for (const state of ["hidden", "visible"]) {
      Object.defineProperty(document, "visibilityState", { value: state, configurable: true })
      document.dispatchEvent(new Event("visibilitychange"))
    }
  })
  await expect(other.getByRole("heading", { level: 1 })).toHaveText("Hello again")
  // Parts of Money are read a moment after the page. What came after the lock was refused.
  await page.close()
  expectRefusals(problems, 423)
})
