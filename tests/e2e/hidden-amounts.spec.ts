import type { Browser, Page } from "@playwright/test"
import { savedFor, trackedSince, twoMonths } from "../fixtures/two-months"
import { add, button, field, type } from "../helpers/add-screen"
import { fixedNow } from "../helpers/clock"
import { changeSettings } from "../helpers/database"
import { insertMoney } from "../helpers/lists"
import { expectNothingSideways, look } from "../helpers/look"
import { expect, expectRefusals, test } from "../helpers/story"

/* Somebody is sitting next to Meena: no figure is anywhere in the app, seen or read out. */

const state = process.env.E2E_STATE ?? ""

test.beforeEach(async () => {
  await insertMoney(state, { ...twoMonths, goals: savedFor })
  await changeSettings(state, { tracking_since: trackedSince })
})

/** All that a page shows or tells: words, names for a screen reader, what is in a field, the title. */
const told = (page: Page) =>
  page.evaluate(() => {
    const names = [
      "aria-label",
      "aria-valuetext",
      "aria-description",
      "title",
      "alt",
      "placeholder",
    ]
    const spoken = [...document.querySelectorAll("*")].flatMap((element) => [
      ...names.map((name) => element.getAttribute(name)),
      element instanceof HTMLInputElement ? element.value : null,
    ])
    // A field for an amount that waits for its first digit says ₹0, which is nobody's figure.
    const isEmpty = (words: string | null) => words === "₹0"
    const body = document.body.cloneNode(true) as HTMLElement
    for (const field of body.querySelectorAll("[role=textbox]"))
      if (isEmpty(field.textContent)) field.remove()
    return [document.title, body.textContent, ...spoken.filter((words) => !isEmpty(words))]
      .filter(Boolean)
      .join("\n")
  })

/** A number beside a sign, one as large as money is written, or a part of one in percent. */
const figures = /[₹]\s?[-−+]?\d[\d,.]*|\d,\d{2,3}\b|\d+% of/g
/** Which way an amount goes says something about it too. */
const ways = /(?<!or )(more|less)( owed)? than|(over|left) today|more came back/g
const figuresOn = async (page: Page) => [
  // The two ways to write a large number, which can be chosen under Look.
  ...(await told(page))
    .replaceAll(/1,00,000(?=100,000)|(?<=1,00,000)100,000/g, "")
    .matchAll(figures),
  ...(await told(page)).matchAll(ways),
]
const expectNoFigure = async (page: Page, where: string) => {
  expect((await figuresOn(page)).map(String), where).toEqual([])
}

/** What is read from the server is there: no part of the page is still on its way. */
const settled = async (page: Page) => {
  await page.waitForLoadState("networkidle")
  await expect(page.getByRole("status").filter({ hasText: /^(Loading|Opening)/ })).toHaveCount(0)
}

/** Leaves what is open, and throws away what is half-written in it. */
async function close(page: Page) {
  const dialog = page.getByRole("dialog")
  const letGo = button(page, /^Throw (it|them) away$/)
  await expect(async () => {
    if (await letGo.isVisible()) await letGo.click()
    else if ((await dialog.count()) > 0) await page.keyboard.press("Escape")
    await expect(dialog).toHaveCount(0, { timeout: 700 })
  }).toPass()
}

async function hideAmounts(page: Page, isMobile: boolean) {
  await page.goto("/")
  if (isMobile) {
    await button(page, "More").click()
    await button(page, /^Hide amounts/).click()
  } else {
    await page.getByRole("link", { name: "Settings" }).click()
    await page.getByRole("link", { name: /^Look/ }).click()
    await page.getByRole("switch", { name: "Hide amounts" }).click()
  }
  await expect(page.getByText("Hide amounts: on")).toBeVisible()
}

/** Where the links of a page lead, one of each kind: an account is like another account. */
const linksOf = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLAnchorElement>("a[href]")]
      .filter(({ origin }) => origin === location.origin)
      .map(({ pathname, search }) => pathname + search),
  )

test("no page and no sheet has a figure, wherever the links lead", async ({
  page,
  isMobile,
  problems,
}) => {
  // It takes one minute on a Mac that has other work too.
  test.setTimeout(240_000)
  await page.goto("/")
  await settled(page)
  // With amounts in sight there are many, so the search is not blind.
  expect((await figuresOn(page)).length).toBeGreaterThan(5)
  await hideAmounts(page, isMobile)

  const seen = new Map<string, number>()
  const waiting = ["/"]
  for (let at = waiting.shift(); at !== undefined; at = waiting.shift()) {
    const [path = at] = at.split("?")
    const times = seen.get(path) ?? 0
    // Each kind of account and a few categories. The rest of the app has one of each.
    if (times >= (path === "/money/account" ? 9 : path === "/money/category" ? 2 : 1)) continue
    seen.set(path, times + 1)
    await page.goto(at)
    await settled(page)
    await expectNoFigure(page, at)
    waiting.push(...(await linksOf(page)))

    // Whatever opens over the page.
    const opens = page.locator("#content").getByRole("button")
    const names = await opens.evaluateAll((all) => all.map((one) => one.textContent.trim()))
    const tried = new Set<string>()
    for (const [place, name] of names.entries()) {
      // One row of a list is like the next.
      const kind = name.replaceAll(/\d+/g, "#").slice(0, 12)
      if (times > 0 || tried.has(kind) || tried.size > 14) continue
      tried.add(kind)
      const one = opens.nth(place)
      if (!(await one.isVisible()) || !(await one.isEnabled())) continue
      // With a key, as the cards of a stack cover each other.
      await one.press("Enter")
      const dialog = page.getByRole("dialog")
      if ((await dialog.count()) === 0) continue
      await settled(page)
      await expectNoFigure(page, `${at}, after ${name}`)
      await close(page)
    }
  }
  expect([...seen.keys()].sort()).toEqual(
    expect.arrayContaining([
      "/",
      "/money",
      "/money/account",
      "/money/accounts",
      "/money/bills",
      "/money/category",
      "/money/entries",
      "/money/income",
      "/money/person",
      "/money/plan",
      "/settings",
      "/settings/look",
      "/settings/privacy",
    ]),
  )
  expect(seen.get("/money/account")).toBeGreaterThan(5)
  // The files of "Your data" want a finger first.
  expectRefusals(problems, 403)
})

test("what is typed can be read, and what a save does cannot", async ({ page, isMobile }) => {
  await hideAmounts(page, isMobile)
  await page.goto("/money")
  await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Add" }).click()
  await type(page, "240")
  await page.getByRole("radio", { name: "Food", exact: true }).click()
  await expect(field(page, "Amount")).toHaveText("₹240")
  await expect(button(page, "Save ₹240")).toBeVisible()
  await expect(add(page).getByRole("status").filter({ hasText: "Safe to spend" })).toContainText(
    "₹••••",
  )
  const typed = (await figuresOn(page)).map(String)
  expect(new Set(typed)).toEqual(new Set(["₹240"]))
  await button(page, "Save ₹240").click()
  await expect(page.getByText("₹•••• saved to Food")).toBeVisible()
  await expect(add(page)).toHaveCount(0)
  await expectNoFigure(page, "after the save")
})

const otherDevice = async (browser: Browser, page: Page) => {
  const context = await browser.newContext({
    baseURL: new URL(page.url()).origin,
    // Its own storage, and the same person.
    storageState: { cookies: await page.context().cookies(), origins: [] },
  })
  const other = await context.newPage()
  await other.clock.setFixedTime(fixedNow)
  return other
}

test("the look follows its owner to another device, and stays on the lock", async ({
  page,
  browser,
  isMobile,
}) => {
  await page.goto("/settings")
  await page.getByRole("link", { name: "Look Auto, blue sky" }).click()
  await look(page, "look")
  await expectNothingSideways(page, isMobile)
  const other = await otherDevice(browser, page)
  await other.goto("/money")
  await settled(other)
  const chosen = (one: Page) =>
    one.evaluate(() => Object.fromEntries(Object.entries(document.documentElement.dataset)))
  expect(await chosen(other)).toMatchObject({ theme: "auto", sky: "blue" })

  for (const name of ["Night", "Sea", "Violet", "Rs", "100,000", "Calm"]) {
    await page.getByRole("radio", { name, exact: true }).click()
    await expect(page.getByRole("radio", { name, exact: true })).toBeChecked()
  }
  await expect(page.getByText("Movement: Calm")).toBeVisible()
  const changed = { theme: "night", sky: "sea", buttons: "violet", motion: "calm" }
  expect(await chosen(page)).toMatchObject(changed)
  await look(page, "look-changed")

  // Only opened, not told anything.
  await other.reload()
  await expect.poll(() => chosen(other)).toMatchObject(changed)
  await expect(other.getByText(/^Rs\d/).first()).toBeVisible()
  if (isMobile) await other.getByRole("button", { name: "More" }).click()
  await other.getByRole("button", { name: /^Lock now/ }).click()
  await expect(other.getByRole("heading", { level: 1 })).toHaveText("Hello again")
  expect(await chosen(other)).toMatchObject(changed)
  await other.reload()
  await expect(other.getByRole("heading", { level: 1 })).toHaveText("Hello again")
  expect(await chosen(other)).toMatchObject(changed)
  await other.context().close()
})
