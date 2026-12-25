import type { Page } from "@playwright/test"
import { readPages } from "../../scripts/pages.mjs"
import { expectNoAxeFindings } from "../helpers/axe"
import { expect, test } from "../helpers/story"

/** The patterns, and what they open on top of the page. */
const drawn = "[data-state-of] *, [data-base-ui-portal] *"

/** Opens the largest of what is drawn on top: a sheet in a sheet, and a toast. */
async function openAll(page: Page) {
  await page.getByRole("button", { name: "Show it" }).click()
  await page.getByRole("button", { name: "Open Gym" }).click()
  await page.getByRole("button", { name: "Open Cancel" }).click()
  await expect(page.getByRole("dialog", { name: "Cancel" })).toBeVisible()
}

const sizes = [
  { name: "a phone", width: 390, text: "100%" },
  { name: "a desktop", width: 1100, text: "100%" },
  { name: "a phone with text at 200%", width: 390, text: "200%" },
]

async function openGallery(page: Page, { width, text = "100%" }: { width: number; text?: string }) {
  await page.setViewportSize({ width, height: 844 })
  await page.goto("/gallery")
  await page.evaluate((size) => {
    document.documentElement.style.fontSize = size
  }, text)
  await expect(page.locator("[data-state-of]").first()).toBeVisible()
}

for (const size of sizes) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`everybody can use it on ${size.name}, ${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme })
      await openGallery(page, size)
      await expectNoAxeFindings(page)
      const wide = await page.evaluate(() => document.documentElement.scrollWidth)
      expect(wide, "nothing scrolls sideways").toBeLessThanOrEqual(size.width)

      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" })
      await openAll(page)
      await expectNoAxeFindings(page)
    })
  }
}

test("the keypad of the gallery writes both zeros of 00", async ({ page }) => {
  await openGallery(page, { width: 390 })
  const keypad = page.locator("[data-state-of=keypad]")
  for (const name of ["1", "00"]) await keypad.getByRole("button", { name, exact: true }).click()
  await expect(keypad.getByText("100", { exact: true })).toBeVisible()
})

test("two buttons stand side by side, and in a stack when text is large", async ({ page }) => {
  const tops = () =>
    page
      .locator("[data-state-of=button-pair]")
      .first()
      .getByRole("button")
      .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().top))

  await openGallery(page, { width: 390 })
  const [one, other] = await tops()
  expect(one).toBe(other)

  await openGallery(page, { width: 390, text: "200%" })
  const [first = 0, second = 0] = await tops()
  expect(second).toBeGreaterThan(first)
})

test("what has a ground of its own has a line in forced colours and high contrast", async ({
  page,
}) => {
  await openGallery(page, { width: 390 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openAll(page)
  // Elements that forced colours leave alone show themselves. Text for screen readers is not seen.
  const grounds = await page.locator(drawn).evaluateAll((elements) =>
    elements.flatMap((element, index) => {
      const { backgroundColor, clipPath } = getComputedStyle(element)
      const seen = element.getBoundingClientRect().width > 1 && clipPath === "none"
      return seen && !backgroundColor.endsWith(", 0)") ? [index] : []
    }),
  )
  expect(grounds.length).toBeGreaterThan(0)

  for (const media of [{ forcedColors: "active" }, { contrast: "more" }] as const) {
    await page.emulateMedia({ forcedColors: "none", contrast: "no-preference", ...media })
    const bare = await page.locator(drawn).evaluateAll(
      (elements, asked) =>
        elements.flatMap((element, index) => {
          if (!asked.includes(index)) return []
          const { borderTopWidth, forcedColorAdjust } = getComputedStyle(element)
          return parseFloat(borderTopWidth) > 0 || forcedColorAdjust === "none"
            ? []
            : [element.outerHTML.slice(0, 200)]
        }),
      grounds,
    )
    expect(bare).toEqual([])
  }
})

test("whatever takes the focus shows it, also in forced colours", async ({ page }) => {
  await openGallery(page, { width: 390 })
  for (const forcedColors of ["none", "active"] as const) {
    await page.emulateMedia({ forcedColors })
    await page.getByRole("heading", { name: "Gallery" }).click()
    const seen = new Set<string>()
    for (;;) {
      await page.keyboard.press("Tab")
      const focused = await page.evaluate(() => {
        const element = document.activeElement
        if (element === null || element === document.body) return null
        const parts = [element, ...element.querySelectorAll("*"), element.parentElement]
        const shows = parts.some((part) => {
          if (!part) return false
          const { outlineStyle, outlineWidth } = getComputedStyle(part)
          return outlineStyle !== "none" && parseFloat(outlineWidth) >= 2
        })
        const position = [...document.querySelectorAll("*")].indexOf(element)
        return { shows, which: `${position} ${element.outerHTML.slice(0, 160)}` }
      })
      if (focused === null || seen.has(focused.which)) break
      seen.add(focused.which)
      expect(focused.shows, focused.which).toBe(true)
    }
    expect(seen.size).toBeGreaterThan(3)
  }
})

test("calm movement leaves nothing that moves", async ({ page }) => {
  await openGallery(page, { width: 390 })
  await openAll(page)
  const moving = () =>
    page.locator(drawn).evaluateAll((elements) =>
      elements
        .filter((element) => {
          const { transitionDuration, animationName, animationDuration } = getComputedStyle(element)
          return /[1-9]/.test(
            transitionDuration + (animationName === "none" ? "" : animationDuration),
          )
        })
        .map((element) => element.outerHTML.slice(0, 160)),
    )
  await page.emulateMedia({ reducedMotion: "no-preference" })
  expect((await moving()).length).toBeGreaterThan(0)
  await page.emulateMedia({ reducedMotion: "reduce" })
  expect(await moving()).toEqual([])
})

test("the real build has no gallery", async ({ request }) => {
  expect(readPages("out").map(({ address }) => address)).not.toContain("/gallery")
  expect(readPages("out-gallery").map(({ address }) => address)).toContain("/gallery")
  expect((await request.get("/gallery")).status()).toBe(200)
})
