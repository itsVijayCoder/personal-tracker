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

/** Nothing scrolls sideways, on the narrowest screens and with text twice as large. */
export async function expectNothingSideways(page: Page, isMobile: boolean): Promise<void> {
  const before = page.viewportSize()
  for (const width of isMobile ? [320, 360, 390] : [900, 1100]) {
    for (const text of ["100%", "200%"]) {
      await page.setViewportSize({ width, height: 700 })
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = size
      }, text)
      const about = `at ${width} with text at ${text}`
      const wide = await page.evaluate(() => document.documentElement.scrollWidth)
      expect(wide, about).toBeLessThanOrEqual(width)
      // A sheet scrolls by itself, so the page does not tell.
      const beside = await page.evaluate(() =>
        [...document.querySelectorAll('[data-slot="drawer-content"]')].map(
          ({ scrollWidth, clientWidth }) => scrollWidth - clientWidth,
        ),
      )
      expect(Math.max(0, ...beside), `in a sheet ${about}`).toBe(0)
    }
  }
  await page.evaluate(() => {
    document.documentElement.style.fontSize = ""
  })
  if (before !== null) await page.setViewportSize(before)
}
