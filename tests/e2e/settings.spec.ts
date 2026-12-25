import type { Page } from "@playwright/test"
import { expectNoAxeFindings } from "../helpers/axe"
import { expect, test } from "../helpers/story"

const heading = (page: Page) => page.getByRole("heading", { level: 1 })
const sheets = ["Passkeys", "Signed-in devices"]

async function openPrivacy(page: Page) {
  await page.goto("/settings")
  const row = page.getByRole("link", { name: "Privacy and lock Locks after 1 minute" })
  await row.click()
  await expect(heading(page)).toHaveText("Privacy and lock")
  await expect(page.getByRole("button", { name: "Signed-in devices 1" })).toBeVisible()
}

test("everybody can use Settings, by day and by night, with large text", async ({
  page,
  isMobile,
}) => {
  const look = async (name: string) => {
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" })
      await expectNoAxeFindings(page)
      const folder = process.env.PICTURES
      if (folder !== undefined) {
        const file = `${isMobile ? 390 : 1100}-${name.replace(/\W+/g, "-")}-${colorScheme}.png`
        await page.screenshot({ path: `${folder}/${file}` })
      }
    }
  }
  await page.goto("/settings")
  await expect(page.getByText("Locks after 1 minute")).toBeVisible()
  await look("settings")
  await openPrivacy(page)
  await look("privacy")
  for (const name of sheets) {
    await page.getByRole("button", { name: new RegExp(`^${name}`) }).click()
    await expect(page.getByRole("dialog", { name })).toBeVisible()
    await expect(page.getByRole("dialog").getByText("Ravi's phone")).toBeVisible()
    await look(name)
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toHaveCount(0)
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

test("a choice about the lock is kept, and Back leads the way it came", async ({
  page,
  isMobile,
}) => {
  await openPrivacy(page)
  await page.getByRole("radio", { name: "5 min" }).click()
  await expect(page.getByText("Lock after: 5 min")).toBeVisible()
  await page.getByRole("switch", { name: "Ask for fingerprint first" }).click()
  await expect(page.getByText("Ask for fingerprint first: off")).toBeVisible()

  await page.getByRole("link", { name: "Change MPIN" }).click()
  await expect(heading(page)).toHaveText("Choose an MPIN")
  await page.getByRole("link", { name: "Back" }).click()
  await expect(heading(page)).toHaveText("Privacy and lock")
  if (isMobile) await page.getByRole("link", { name: "Back" }).click()
  else await page.getByRole("link", { name: "Settings" }).click()
  await expect(page.getByText("Locks after 5 minutes")).toBeVisible()

  // The lock follows it from the next time on, and starts with the keys.
  if (isMobile) await page.getByRole("button", { name: "More" }).click()
  await page.getByRole("button", { name: /^Lock now/ }).click()
  await expect(page.getByRole("button", { name: "Delete" })).toBeVisible()
})

test("signing out this device leads to sign-in, and nothing opens the app again", async ({
  page,
}) => {
  await openPrivacy(page)
  await page.getByRole("button", { name: /^Signed-in devices/ }).click()
  await page.getByRole("button", { name: "Sign out Ravi's phone" }).click()
  await expect(heading(page)).toHaveText("Welcome back")
  await page.goto("/money")
  await expect(heading(page)).toHaveText("Welcome back")
  expect(new URL(page.url()).pathname).toBe("/sign-in")
})
