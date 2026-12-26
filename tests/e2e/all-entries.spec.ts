import type { Page } from "@playwright/test"
import type { MoneyLists, StoredEntry } from "../../src/modules/money/domain"
import { addDays } from "../../src/shared/date"
import { entryRow } from "../fixtures/lists"
import { balanceOf, button, choice, field, type } from "../helpers/add-screen"
import { ageChecks } from "../helpers/database"
import { addAccounts, insertEntries, insertStartLists, readLists } from "../helpers/lists"
import { expectNothingSideways, look } from "../helpers/look"
import { expect, test } from "../helpers/story"

/* Finding an entry, changing it and deleting it. */

const state = process.env.E2E_STATE ?? ""
const today = "2026-12-25"

/** Finds the ids of what a test calls by name. */
const idsIn = ({ accounts, categories }: MoneyLists) => {
  const of = (name: string) => {
    const found = [...accounts, ...categories].find((one) => one.name === name)
    if (found === undefined) throw new Error(`no ${name}`)
    return found.id
  }
  return of
}

test.beforeEach(async ({ page }) => {
  await addAccounts(page, await insertStartLists(state))
  await ageChecks(state)
  await page.goto("/money")
  const of = idsIn(await readLists(page))
  const bought = (note: string, amount: number, change: Partial<StoredEntry> = {}) =>
    entryRow(note, {
      ...{ note, amount: amount * 100, date: today },
      ...{ accountId: of("Everyday card"), categoryId: of("Food") },
      ...change,
    })
  await insertEntries(state, [
    bought("Lunch", 220, { enteredAt: 9 }),
    bought("Auto 50% off", 60, { enteredAt: 8, categoryId: of("Travel") }),
    bought("Shirt", 570, { enteredAt: 7, kind: "back", categoryId: of("Shopping") }),
    bought("Vegetables", 570, { date: addDays(today, -1), categoryId: of("Groceries") }),
    bought("Cash", 2_000, {
      ...{ note: "", kind: "move", categoryId: null, date: addDays(today, -1) },
      ...{ accountId: of("Main bank"), toAccountId: of("Cash") },
    }),
    bought("December pay", 48_000, {
      ...{ kind: "in", accountId: of("Main bank"), categoryId: of("Salary") },
      date: addDays(today, -2),
    }),
  ])
})

const openAll = async (page: Page) => {
  await page.getByRole("link", { name: "All entries" }).click()
  await expect(page.getByRole("heading", { name: "All entries" })).toBeVisible()
  await expect(button(page, /^Lunch|^Tea/).first()).toBeVisible()
}
const search = (page: Page) => page.getByRole("searchbox")
const rows = (page: Page) => page.getByRole("listitem").getByRole("button")
const found = (page: Page) => page.getByRole("status").first()

test("an entry is found by its shop, its category or its amount", async ({ page, isMobile }) => {
  test.slow()
  await openAll(page)
  await expect(rows(page)).toHaveCount(6)
  await look(page, "entries")
  await expectNothingSideways(page, isMobile)

  await search(page).fill("570")
  await expect(rows(page)).toHaveCount(2)
  // Bought and given back, so nothing was spent.
  await expect(found(page)).toHaveText("2 entries")
  await search(page).fill("%")
  await expect(rows(page)).toHaveCount(1)
  await search(page).fill("food")
  await expect(found(page)).toHaveText("1 entry, ₹220 spent")
  await look(page, "entries-search")
  await expectNothingSideways(page, isMobile)
  await search(page).fill("zzz")
  await expect(found(page)).toHaveText("Nothing matches. Try a shop, a category or an amount.")
  await look(page, "entries-none")
  expect(page.url()).not.toContain("zzz")
  await search(page).fill("")

  await button(page, "Transfers").click()
  await expect(rows(page)).toHaveCount(1)
  await look(page, "entries-transfers")
  // The filter is in the address.
  await page.reload()
  await expect(button(page, "Transfers")).toHaveAttribute("aria-pressed", "true")
  await expect(rows(page)).toHaveCount(1)
  await button(page, "Main bank").click()
  await expect(rows(page)).toHaveCount(2)
})

test("an entry is changed and deleted, and both can be undone", async ({ page, isMobile }) => {
  test.slow()
  const before = await balanceOf(page, "Everyday card")
  if (before === undefined) throw new Error("no balance")
  await openAll(page)
  await button(page, /^Lunch/).click()
  await expect(page.getByRole("dialog", { name: "Change entry" })).toBeVisible()
  await expect(field(page, "Amount")).toHaveText("₹220")
  await expect(choice(page, "Food")).toBeChecked()
  await look(page, "editing")
  await expectNothingSideways(page, isMobile)
  await type(page, "5")
  await look(page, "editing-changed")
  await expect(button(page, "Save changes")).toBeInViewport({ ratio: 1 })
  await button(page, "Save changes").click()
  await expect(button(page, /^Lunch.*₹2,205/)).toBeVisible()
  // More is owed on the card.
  expect(await balanceOf(page, "Everyday card")).toBe(before - 1_985_00)
  await button(page, "Undo").click()
  await expect(button(page, /^Lunch.*₹220/)).toBeVisible()
  await expect.poll(() => balanceOf(page, "Everyday card")).toBe(before)

  await button(page, /^Lunch/).click()
  await button(page, "Delete").click()
  await expect(button(page, /^Lunch/)).toBeHidden()
  await look(page, "entry-deleted")
  expect(await balanceOf(page, "Everyday card")).toBe(before + 220_00)
  await button(page, "Undo").click()
  await expect(button(page, /^Lunch/)).toBeVisible()
  await expect.poll(() => balanceOf(page, "Everyday card")).toBe(before)
})

test("the same with the keys alone", async ({ page }) => {
  await openAll(page)
  await search(page).focus()
  await page.keyboard.type("lunch")
  await expect(rows(page)).toHaveCount(1)
  await rows(page).first().focus()
  await page.keyboard.press("Enter")
  await expect(field(page, "Amount")).toBeFocused()
  await page.keyboard.press("Backspace")
  await expect(field(page, "Amount")).toHaveText("₹22")
  await page.keyboard.press("Enter")
  await expect(page.getByRole("dialog", { name: "Change entry" })).toBeHidden()
  await expect(button(page, /^Lunch.*₹22$/)).toBeFocused()
})

test("ten thousand entries scroll like ten, and Back finds the place again", async ({ page }) => {
  test.slow()
  const of = idsIn(await readLists(page))
  const many = Array.from({ length: 10_000 }, (_, n) =>
    entryRow("", {
      id: `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`,
      ...{ note: `Tea ${String(n)}`, amount: 100 + n, categoryId: of("Food") },
      ...{ accountId: of("Main bank"), date: addDays(today, -3 - Math.floor(n / 10)) },
      enteredAt: 10_000 - n,
    }),
  )
  await insertEntries(state, many)
  await openAll(page)
  for (let shown = 80; shown <= 800; shown += 40) {
    await button(page, "Show older entries").click()
    await expect(rows(page)).toHaveCount(shown)
  }

  /** How long the page took for each picture while it moved from end to end. */
  const times = await page.evaluate(
    () =>
      new Promise<number[]>((resolve) => {
        const steps = 90
        const all: number[] = []
        const far = document.documentElement.scrollHeight - window.innerHeight
        const next = (before: number) => (now: number) => {
          all.push(now - before)
          if (all.length > steps) {
            resolve(all.slice(1).sort((a, b) => a - b))
            return
          }
          window.scrollTo(0, (far * all.length) / steps)
          requestAnimationFrame(next(now))
        }
        requestAnimationFrame((now) => requestAnimationFrame(next(now)))
      }),
  )
  expect(times[45], "most pictures are in time").toBeLessThan(34)

  await button(page, /^Tea 700 /).scrollIntoViewIfNeeded()
  const place = await page.evaluate(() => window.scrollY)
  expect(place).toBeGreaterThan(10_000)
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Home" }).click()
  await expect(page.getByRole("heading", { name: "All entries" })).toBeHidden()
  await page.goBack()
  await expect(button(page, /^Tea 700 /)).toBeInViewport()
})
