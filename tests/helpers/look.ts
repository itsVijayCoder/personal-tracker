import type { Page } from "@playwright/test"
import { expectNoAxeFindings } from "./axe"
import { expect } from "./story"

/** Something that still fades in is lighter than it will be. */
const arrived = (page: Page): Promise<unknown> =>
  page.evaluate(() =>
    Promise.allSettled(
      document
        .getAnimations()
        .filter((one) => one.effect?.getComputedTiming().endTime !== Infinity)
        .map((one) => one.finished),
    ),
  )

/**
 * Looks at what is open by day and by night, for everybody. With `PICTURES=<folder>` it also leaves
 * pictures there, to hold against the prototype.
 */
export async function look(page: Page, name: string): Promise<void> {
  const width = page.viewportSize()?.width ?? 0
  // Until the server has said who may see the page, there is only "Opening the app…".
  await expect(page.locator("h1").first()).toBeAttached()
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" })
    await arrived(page)
    await expectNoAxeFindings(page)
    const folder = process.env.PICTURES
    if (folder === undefined) continue
    const about = `${width}-${name.replace(/\W+/g, "-")}`
    const time = colorScheme === "light" ? "day" : "night"
    await page.screenshot({ path: `${folder}/${about}-${time}.png` })
    await page.screenshot({ path: `${folder}/${about}-full-${time}.png`, fullPage: true })
  }
}

/** What is wider than the page or its sheet. A sheet scrolls by itself, so the page does not tell. */
const tooWide = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll('[data-slot="drawer-content"]')]
      .filter(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth)
      .map((whole) => {
        const end = whole.getBoundingClientRect().left + whole.clientWidth
        const mayScroll = (one: Element | null): boolean =>
          one !== null &&
          one !== whole &&
          (getComputedStyle(one).overflowX !== "visible" || mayScroll(one.parentElement))
        const over = [...whole.querySelectorAll("*")]
          .filter((one) => one.getBoundingClientRect().right > end + 0.5)
          .filter((one) => !mayScroll(one.parentElement))
          .map((one) => `${one.tagName} ${one.textContent.slice(0, 40)}`)
        return `${whole.scrollWidth - whole.clientWidth} px: ${over.slice(-4).join(", ")}`
      }),
  )

/** Nothing scrolls sideways, on the narrowest screens, with text twice as large and wide letters. */
export async function expectNothingSideways(page: Page, isMobile: boolean): Promise<void> {
  const before = page.viewportSize()
  for (const width of isMobile ? [320, 360, 390] : [900, 1100]) {
    for (const [text, font] of [
      ["100%", ""],
      ["200%", ""],
      // Letters depend on the device, and some have wider ones than this computer.
      ["200%", "Verdana, DejaVu Sans, sans-serif"],
    ] as const) {
      await page.setViewportSize({ width, height: 700 })
      await page.evaluate(
        ([size, family]) => {
          document.documentElement.style.fontSize = size
          document.body.style.fontFamily = family
        },
        [text, font] as const,
      )
      expect(await tooWide(page), `at ${width} with text at ${text} ${font}`).toEqual([])
    }
  }
  await page.evaluate(() => {
    document.documentElement.style.fontSize = ""
    document.body.style.fontFamily = ""
  })
  if (before !== null) await page.setViewportSize(before)
}
