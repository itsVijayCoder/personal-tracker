import type { Browser, Locator, Page, Request } from "@playwright/test"
import { accessContracts } from "../../src/modules/access/domain"
import { Fingerprint } from "../helpers/authenticator"
import { fixedNow } from "../helpers/clock"
import { madeUpSecrets } from "../helpers/secrets.mjs"
import { pin } from "../helpers/signed-in"
import { expect, test } from "../helpers/story"

/* With real passkeys, from the first page to the last recovery code. */

test.use({ stage: "nobody" })

const wrongPin = "739164"
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name })
const expectTitle = (page: Page, title: string) =>
  expect(page.getByRole("heading", { level: 1 })).toHaveText(title)

/** The browser writes each refusal of the server into its console. Anything else is a fault. */
function expectRefusals(problems: string[], ...statuses: number[]) {
  const said = statuses.map((status) => `status of ${status} `)
  const others = problems.splice(0).filter((line) => !said.some((one) => line.includes(one)))
  expect(others).toEqual([])
}
const unlock = (page: Page) => button(page, /^Unlock with/).click()

/** Pages whose app has opened and told the server that somebody is there. */
const reported = new WeakSet<Page>()

/**
 * Each time the app opens it reports a touch. The server refuses one that arrives after a lock, and
 * nobody locks as fast as a test. So a test waits for the report, as it would for a figure.
 */
function followReports(page: Page): void {
  let latest: Request | null = null
  page.on("request", (request) => {
    const isReport = new URL(request.url()).pathname === accessContracts.touch.path
    // It opens with a page, and with each step that lets somebody in.
    const isStep = request.method() === "POST" && request.url().includes("/api/access/")
    if (isReport) latest = request
    else if (isStep || request.isNavigationRequest()) latest = null
    else return
    reported.delete(page)
  })
  page.on("requestfinished", (request) => {
    if (request === latest) reported.add(page)
  })
}

/** Another device of the same person, with nothing on it yet. */
async function newDevice(browser: Browser, at: Page) {
  const context = await browser.newContext({
    baseURL: new URL(at.url()).origin,
    // Its name in the list of devices comes from this.
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/150.0.0.0 Safari/537.36 Edg/150.0",
  })
  const page = await context.newPage()
  followReports(page)
  await page.clock.setFixedTime(fixedNow)
  return { page, fingerprint: await Fingerprint.on(page) }
}

/** Two steps that come after every new passkey, and what comes after them. Gives back the codes. */
async function choosePinAndSaveCodes(page: Page, digits: string, next = "Home"): Promise<string[]> {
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

/** The shortest way through the steps about money: one figure. */
async function setUpMoney(page: Page) {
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

async function setUp(page: Page) {
  followReports(page)
  const fingerprint = await Fingerprint.on(page)
  await page.goto("/")
  await expectTitle(page, "Set up your tracker")
  await page.getByLabel("Set-up code").fill(madeUpSecrets.SET_UP_CODE)
  await button(page, "Create passkey").click()
  const codes = await choosePinAndSaveCodes(page, pin, "Your bank account")
  await setUpMoney(page)
  return { fingerprint, codes }
}

async function lock(page: Page) {
  await expect.poll(() => reported.has(page), "the app says that somebody is there").toBe(true)
  const more = button(page, "More")
  if (await more.isVisible()) await more.click()
  await button(page, /^Lock now/).click()
  await expectTitle(page, "Hello again")
}

/** What is drawn over something while the app is put away, as the list of open apps shows it. */
async function topWhileAway(page: Page, what: Locator) {
  const turn = (to: DocumentVisibilityState) =>
    page.evaluate((state) => {
      Object.defineProperty(document, "visibilityState", { value: state, configurable: true })
      document.dispatchEvent(new Event("visibilitychange"))
    }, to)
  await turn("hidden")
  const top = await what.evaluate((element) => {
    const { x, y } = element.getBoundingClientRect()
    const cover = document.querySelector<HTMLElement>("[data-slot=sky-cover]")
    // A press goes through it, and so would this question.
    cover?.style.setProperty("pointer-events", "auto")
    const found = document.elementFromPoint(x + 5, y + 5)?.getAttribute("data-slot")
    cover?.style.removeProperty("pointer-events")
    return found
  })
  await turn("visible")
  return top
}

async function openPrivacy(page: Page) {
  await page.goto("/settings/privacy")
  await expectTitle(page, "Privacy and lock")
}

test("set up, lock, unlock with each, and five wrong tries", async ({ page, problems }) => {
  const { fingerprint } = await setUp(page)

  await lock(page)
  await unlock(page)
  await expectTitle(page, "Home")

  await page.goto("/ideas")
  await expectTitle(page, "Ideas")
  await lock(page)
  await fingerprint.recognises(false)
  await unlock(page)
  await expect(page.getByText("That did not work. Try again.")).toBeVisible()
  await button(page, "Use MPIN").click()
  await page.keyboard.type(pin)
  await expectTitle(page, "Ideas")

  await lock(page)
  await button(page, "Use MPIN").click()
  for (const left of ["4 tries", "3 tries", "2 tries", "1 try"]) {
    await page.keyboard.type(wrongPin)
    await expect(page.getByText(`Wrong MPIN. ${left} left.`)).toBeVisible()
  }
  await page.keyboard.type(wrongPin)
  await expect(page.getByText(/^MPIN is off on this/)).toBeVisible()
  await expect(button(page, "1")).toBeDisabled()
  // Closing the app gives no new tries.
  await page.reload()
  await expect(page.getByText(/^MPIN is off\. Five wrong tries/)).toBeVisible()

  // An app that was closed asks for the fingerprint by itself.
  await page.goto("about:blank")
  await fingerprint.recognises(true)
  await page.goto("/ideas")
  await expectTitle(page, "Ideas")
  await lock(page)
  await button(page, "Use MPIN").click()
  await page.keyboard.type(pin)
  await expectTitle(page, "Ideas")
  expectRefusals(problems, 422, 429)
})

test("sign in on a second device, and sign it out from the first", async ({ page, browser }) => {
  const { fingerprint } = await setUp(page)
  const second = await newDevice(browser, page)
  await second.fingerprint.sync(await fingerprint.passkeys())
  await second.page.goto("/money")
  await expectTitle(second.page, "Welcome back")
  await button(second.page, "Use passkey").click()
  await expectTitle(second.page, "Home")

  await openPrivacy(page)
  await button(page, /^Signed-in devices\s*2$/).click()
  await expect(page.getByText("Used today")).toHaveCount(1)
  await button(page, "Sign out Edge on Windows").click()
  await expect(button(page, /^Sign out/)).toHaveCount(1)
  await expect(page.getByText("This device")).toBeVisible()

  await second.page.goto("/money")
  await expectTitle(second.page, "Welcome back")
  await page.goto("/money")
  await expectTitle(page, "Money")
  await second.page.context().close()
})

test("recover with a code after losing everything", async ({ page, browser, problems }) => {
  const { codes } = await setUp(page)
  const [code = ""] = codes
  const { page: next } = await newDevice(browser, page)
  const recover = async (at: Page) => {
    await at.goto("/")
    await button(at, "Use a recovery code").click()
    await at.getByLabel("Recovery code").fill(code.toLowerCase())
    await button(at, "Create passkey").click()
  }
  await recover(next)
  const newCodes = await choosePinAndSaveCodes(next, "608294")
  expect(newCodes.filter((one) => codes.includes(one))).toEqual([])

  // Everything from before is over: the session, and the code that was used.
  await page.goto("/money")
  await expectTitle(page, "Welcome back")
  await recover(page)
  await expect(page.getByRole("alert").filter({ hasText: /\w/ })).toBeVisible()
  await expectTitle(page, "Use a recovery code")

  await lock(next)
  await button(next, "Use MPIN").click()
  await next.keyboard.type("608294")
  await expectTitle(next, "Home")
  await next.context().close()
  expectRefusals(problems, 401, 422)
})

test("keep the keys: another passkey, another MPIN and other codes", async ({ page, problems }) => {
  await setUp(page)
  await openPrivacy(page)
  await button(page, /^Passkeys\s*1$/).click()
  // Another place for passkeys, as this device has one already.
  await Fingerprint.on(page, "usb")
  await button(page, "Add a passkey").click()
  await expect(button(page, /^Remove/)).toHaveCount(2)
  await button(page, /^Remove/)
    .first()
    .click()
  await expect(page.getByText(/two are safer/)).toBeVisible()
  await page.keyboard.press("Escape")

  await page.getByRole("link", { name: "Change MPIN" }).click()
  await expectTitle(page, "Choose an MPIN")
  await page.keyboard.type(wrongPin)
  await expect(page.getByText("Type it again")).toBeVisible()
  await page.keyboard.type(wrongPin)
  await expectTitle(page, "Privacy and lock")
  await expect(page.getByText("MPIN changed")).toBeVisible()

  await page.getByRole("link", { name: "New recovery codes" }).click()
  await button(page, "Show new codes").click()
  await expect(page.getByRole("listitem")).toHaveCount(8)
  expect(await topWhileAway(page, page.getByRole("listitem").first())).toBe("sky-cover")
  // Somebody who leaves now would have none, so the app asks until they are saved.
  await page.goto("/money")
  await expectTitle(page, "Save these codes")
  await button(page, "Show new codes").click()
  await page.getByRole("checkbox", { name: "I have saved these" }).click()
  await button(page, "Continue").click()
  await expectTitle(page, "Home")

  await lock(page)
  await button(page, "Use MPIN").click()
  await page.keyboard.type(wrongPin)
  await expectTitle(page, "Home")
  // Each of the three is refused once, which is how the app learns to ask for the fingerprint.
  expect(problems).toHaveLength(3)
  expectRefusals(problems, 403)
})
