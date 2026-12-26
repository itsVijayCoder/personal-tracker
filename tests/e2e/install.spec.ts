import type { Page } from "@playwright/test"
import { agents } from "../fixtures/agents"
import { expectNothingSideways, look } from "../helpers/look"
import { expect, test } from "../helpers/story"

const row = (page: Page) => page.getByRole("group", { name: "Install app" })

const inSafari = test.extend({
  userAgent: async ({ isMobile }, run) => {
    await run(isMobile ? agents.safariOnIphone : agents.safariOnMac)
  },
})

inSafari(
  "Safari shows how to install the app, also with the keyboard",
  async ({ page, isMobile }) => {
    await page.goto("/settings")
    const button = row(page).getByRole("button")
    await expect(button).toContainText(isMobile ? "on the Home Screen" : "in the Dock")
    expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44)
    await button.focus()
    await page.keyboard.press("Enter")
    const sheet = page.getByRole("dialog", { name: "Install app" })
    await expect(sheet.getByRole("listitem")).toHaveCount(3)
    await expect(sheet).toContainText(isMobile ? "Tap Add to Home Screen" : "Choose Add to Dock")
    await look(page, "install-steps")
    await expectNothingSideways(page, isMobile)
    await page.keyboard.press("Escape")
    await expect(sheet).toHaveCount(0)
    await expect(button).toBeFocused()
  },
)

test("a browser that offered nothing gets no button, and no claim", async ({ page }) => {
  await page.goto("/settings")
  await expect(row(page)).toContainText("This browser has not offered it. It may be installed")
  await expect(row(page).getByRole("button")).toHaveCount(0)
})

/* The offer is made up here. The browser of the tests sends none, so this proves no installation. */
test("an offer that comes on another page is still there in Settings", async ({
  page,
  isMobile,
}) => {
  await page.goto("/")
  await expect(page.getByRole("status")).toHaveText("The app is running.")
  await page.evaluate(() => {
    const prompt = () => Promise.resolve({ outcome: "dismissed" })
    window.dispatchEvent(Object.assign(new Event("beforeinstallprompt"), { prompt }))
  })
  if (isMobile) await page.getByRole("button", { name: "More" }).click()
  await page.getByRole("link", { name: /^Settings/ }).click()
  await row(page).getByRole("button").click()
  await expect(row(page)).toContainText("Not installed.")
  await expect(row(page).getByRole("button")).toHaveCount(0)
})
