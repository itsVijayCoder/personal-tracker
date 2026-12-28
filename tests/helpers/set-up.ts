import type { Page } from "@playwright/test"
import { button } from "./add-screen"
import { Fingerprint } from "./authenticator"
import { madeUpSecrets } from "./secrets.mjs"
import { pin } from "./signed-in"
import { expect } from "./story"

/* The first run up to the steps about money, with a real passkey. */

export const expectTitle = (page: Page, title: string): Promise<void> =>
  expect(page.getByRole("heading", { level: 1 })).toHaveText(title)

/** Two steps that come after every new passkey, and what comes after them. Gives back the codes. */
export async function choosePinAndSaveCodes(
  page: Page,
  digits: string,
  next = "Home",
): Promise<string[]> {
  await expectTitle(page, "Choose an MPIN")
  await expect(page.getByText("Step 2 of 7")).toBeVisible()
  await page.keyboard.type(digits)
  await expect(page.getByText("Type it again")).toBeVisible()
  await page.keyboard.type(digits)
  await expectTitle(page, "Save these codes")
  const codes = await page.getByRole("listitem").allTextContents()
  expect(codes).toHaveLength(8)
  const folder = process.env.PICTURES
  if (folder !== undefined) {
    const width = page.viewportSize()?.width ?? 0
    await page.screenshot({ path: `${folder}/${width}-codes.png` })
  }
  await page.getByRole("checkbox", { name: "I have saved these" }).click()
  await button(page, "Continue").click()
  await expectTitle(page, next)
  return codes
}

/** Steps 1 to 3. The next one asks for a bank account. */
export async function becomeOwner(page: Page) {
  const fingerprint = await Fingerprint.on(page)
  await page.goto("/")
  await expectTitle(page, "Set up your tracker")
  await page.getByLabel("Set-up code").fill(madeUpSecrets.SET_UP_CODE)
  await button(page, "Create passkey").click()
  const codes = await choosePinAndSaveCodes(page, pin, "Your bank account")
  return { fingerprint, codes }
}

/** The shortest way through the steps about money: one figure. */
export async function setUpMoney(page: Page) {
  await page.getByLabel("In it now").fill("60000")
  for (const title of [
    "Anything else?",
    "Cushion and payday",
    "What do you pay with most?",
    "Bills and subscriptions",
  ]) {
    await button(page, "Continue").click()
    await expectTitle(page, title)
  }
  await button(page, "Finish").click()
  await expectTitle(page, "Home")
}
