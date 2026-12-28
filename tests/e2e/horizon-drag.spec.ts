import type { Page } from "@playwright/test"
import { longestWork } from "../helpers/frames"
import { addAccounts, insertStartLists } from "../helpers/lists"
import { expect, test } from "../helpers/story"

// Playwright's own recording takes three times as long for a frame as the page does.
test.use({ trace: "off", screenshot: "off", video: "off" })

const state = process.env.E2E_STATE ?? ""

/** A finger on the line. It goes over all days, a few px at a time. */
async function finger(page: Page) {
  const slider = page.getByRole("slider")
  const box = await slider.boundingBox()
  if (box === null) throw new Error("no horizon")
  const session = await page.context().newCDPSession(page)
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x?: number, y = box.y + 80) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: x === undefined ? [] : [{ x: box.x + x, y }],
    })
  return { touch, slider, width: box.width, top: box.y }
}

test.beforeEach(async ({ page, isMobile }) => {
  test.skip(!isMobile, "a finger is on a phone")
  await addAccounts(page, await insertStartLists(state))
  await page.goto("/")
  await expect(page.getByRole("slider")).toBeVisible()
  await expect(page.getByRole("region", { name: "Coming up" })).toBeVisible()
})

test("Home keeps up with a finger on a slow phone", async ({ page }) => {
  const { touch, slider, width } = await finger(page)
  // Once, so that nothing runs for the first time and the line has risen.
  await slider.press("End")
  await slider.press("Home")
  await page.waitForTimeout(1000)
  const drag = async () => {
    await touch("touchStart", 30)
    for (let x = 30; x < width - 30; x += 5) await touch("touchMove", x)
    await touch("touchEnd")
    await page.waitForTimeout(500)
  }
  // Another program can only make it look slower, so the best of three is what the page needs.
  const times: number[] = []
  for (let time = 0; time < 3; time++)
    times.push(await longestWork(page, { slowedBy: 4, act: drag }))
  await expect(slider).not.toHaveAttribute("aria-valuenow", "0")
  expect(Math.min(...times), `three drags, ms: ${times.join(", ")}`).toBeLessThan(16)
})

test("a finger that goes down scrolls the page and chooses nothing", async ({ page }) => {
  const { touch, slider, width, top } = await finger(page)
  await page.setViewportSize({ width: 390, height: 500 })
  await touch("touchStart", width / 2, top + 100)
  for (let y = 100; y > -100; y -= 10) await touch("touchMove", width / 2 + 2, top + y)
  await touch("touchEnd")
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(50)
  await expect(slider).toHaveAttribute("aria-valuenow", "0")
})
