import type { Page } from "@playwright/test"
import { token } from "../../scripts/tokens.mjs"
import { parseColour } from "../helpers/contrast"
import { expect, test } from "../helpers/story"

const store = (page: Page, preferences: object) =>
  page.addInitScript((text) => {
    localStorage.setItem("preferences", text)
  }, JSON.stringify(preferences))

const groundOf = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor)
const ground = (theme: "day" | "night") => {
  const [red, green, blue] = parseColour(token("background", { theme }))
  return `rgb(${red}, ${green}, ${blue})`
}

test("the chosen look is there before anything is drawn", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" })
  await store(page, { theme: "night", sky: "sea", buttons: "green", motion: "calm" })
  await page.addInitScript(() => {
    // The browser draws nothing before it has a body, so this is the last moment before a flash.
    new MutationObserver((_, observer) => {
      if (document.querySelector("body") === null) return
      observer.disconnect()
      Object.assign(window, { lookAtBody: Object.entries(document.documentElement.dataset) })
    }).observe(document, { childList: true, subtree: true })
  })
  await page.goto("/")
  expect(await page.evaluate(() => (window as { lookAtBody?: unknown }).lookAtBody)).toEqual([
    ["theme", "night"],
    ["sky", "sea"],
    ["buttons", "green"],
    ["motion", "calm"],
  ])
  expect(await groundOf(page)).toBe(ground("night"))
})

test("the look needs none of the app's scripts", async ({ page, problems }) => {
  await page.route("**/_next/**/*.js", (route) => route.abort())
  await store(page, { theme: "night" })
  await page.goto("/")
  expect(await groundOf(page)).toBe(ground("night"))
  problems.length = 0
})

test("without a choice the page follows the device", async ({ page }) => {
  await page.goto("/")
  for (const [colorScheme, theme] of [
    ["dark", "night"],
    ["light", "day"],
  ] as const) {
    await page.emulateMedia({ colorScheme })
    expect(await groundOf(page)).toBe(ground(theme))
  }
})
