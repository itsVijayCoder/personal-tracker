import type { Locator, Page } from "@playwright/test"
import { token } from "../../scripts/tokens.mjs"
import { expectNoAxeFindings } from "../helpers/axe"
import { expect, test } from "../helpers/story"

const inTheBar = ["Home", "Money", "Health", "Ideas"]
const behindMore = ["Documents", "Settings"]
const addressOf = (name: string) => (name === "Home" ? "/" : `/${name.toLowerCase()}`)

const navigation = (page: Page) => page.getByRole("navigation", { name: "Main" })
const more = (page: Page) => page.getByRole("dialog", { name: "More" })

async function expectPlace(page: Page, name: string) {
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name)
  expect(new URL(page.url()).pathname).toBe(addressOf(name))
  await expect(page).toHaveTitle(`${name} · Personal tracker`)
}

const widthOf = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth)

/** Moves the focus with Tab, as somebody without a mouse does. */
async function tabTo(wanted: Locator) {
  for (let press = 0; press < 40; press++) {
    if (await wanted.evaluate((element) => element === document.activeElement)) return
    await wanted.page().keyboard.press("Tab")
  }
  throw new Error(`Tab does not reach ${String(wanted)}`)
}

const ways: { name: string; press: (wanted: Locator) => Promise<void> }[] = [
  {
    name: "by touch or mouse",
    press: async (wanted) => {
      if (test.info().project.name === "phone") await wanted.tap()
      else await wanted.click()
    },
  },
  {
    name: "with the keyboard",
    press: async (wanted) => {
      await tabTo(wanted)
      await wanted.page().keyboard.press("Enter")
    },
  },
]

/** Safari before 26.2 does not say what is in the history. */
const forgetNavigation = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(window, "navigation", { value: undefined })
  })

for (const { name: way, press } of ways) {
  test(`walks through the places ${way}, and back`, async ({ page, isMobile }) => {
    await page.goto("/")
    await expectPlace(page, "Home")
    for (const name of ["Money", "Health", "Ideas", "Home", "Money", ...behindMore]) {
      if (isMobile && behindMore.includes(name)) {
        await press(page.getByRole("button", { name: "More" }))
        await press(more(page).getByRole("link", { name }))
        await expect(more(page)).toBeHidden()
      } else {
        await press(navigation(page).getByRole("link", { name }))
      }
      await expectPlace(page, name)
      // What a screen reader says after a change of page: its title or its heading.
      await expect(page.locator("next-route-announcer [aria-live]")).toContainText(name)
    }
    if (!isMobile) return

    await press(page.getByRole("link", { name: "Back" }))
    await expectPlace(page, "Documents")
    await press(page.getByRole("link", { name: "Back" }))
    await expectPlace(page, "Money")
    await expect(page.getByRole("link", { name: "Back" })).toBeHidden()
  })
}

test("Back leads home when there is nothing to go back to", async ({ page, isMobile }) => {
  test.skip(!isMobile, "a desktop shows every place, and no Back")
  await page.goto("/documents")
  await page.getByRole("link", { name: "Back" }).click()
  await expectPlace(page, "Home")
})

test("Back finds the page before in an older Safari too", async ({ page, isMobile }) => {
  test.skip(!isMobile, "a desktop shows every place, and no Back")
  await forgetNavigation(page)
  const back = page.getByRole("link", { name: "Back" })
  await page.goto("/money")
  await page.getByRole("button", { name: "More" }).click()
  await more(page).getByRole("link", { name: "Documents" }).click()
  await expectPlace(page, "Documents")
  await back.click()
  await expectPlace(page, "Money")

  await page.goto("/documents")
  await back.click()
  await expectPlace(page, "Home")
})

test("Back never leaves the app, also after a reload", async ({ page, isMobile }) => {
  test.skip(!isMobile, "a desktop shows every place, and no Back")
  await forgetNavigation(page)
  const back = page.getByRole("link", { name: "Back" })
  // Something else was open before.
  await page.goto("about:blank")
  await page.goto("/documents")
  await page.getByRole("button", { name: "More" }).click()
  await more(page).getByRole("link", { name: "Settings" }).click()
  await expectPlace(page, "Settings")
  await page.reload()
  await back.click()
  await expectPlace(page, "Documents")
  await back.click()
  await expectPlace(page, "Home")
})

test("the navigation says which place is open", async ({ page, isMobile }) => {
  for (const name of [...inTheBar, ...behindMore]) {
    await page.goto(addressOf(name))
    const current = navigation(page).locator("[aria-current=page]")
    if (isMobile && behindMore.includes(name)) await expect(current).toHaveCount(0)
    else await expect(current).toHaveText(name)
  }
})

test("Add opens a sheet from every place, and gives the focus back", async ({ page }) => {
  for (const name of [...inTheBar, ...behindMore]) {
    await page.goto(addressOf(name))
    const add = navigation(page).getByRole("button", { name: "Add" })
    await add.click()
    await expect(page.getByRole("dialog", { name: "Add" })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toBeHidden()
    await expect(add).toBeFocused()
  }
})

test("Add pressed before its sheet has loaded opens it when it is there", async ({
  page,
  request,
}) => {
  const firstLoad = await (await request.get("/money")).text()
  let release = () => {}
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  let held = 0
  await page.route("**/_next/**/*.js", async (route) => {
    if (!firstLoad.includes(new URL(route.request().url()).pathname)) {
      held++
      await released
    }
    await route.continue()
  })
  await page.goto("/money")
  await expect.poll(() => held).toBeGreaterThan(0)
  await navigation(page).getByRole("button", { name: "Add" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  release()
  await expect(page.getByRole("dialog", { name: "Add" })).toBeVisible()
})

test("amounts can be hidden from More, and stay hidden on the next visit", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "a desktop has no More")
  const hidden = () =>
    page.evaluate(
      () =>
        (JSON.parse(localStorage.getItem("preferences") ?? "{}") as { hidden?: boolean }).hidden,
    )
  await page.goto("/money")
  await page.getByRole("button", { name: "More" }).click()
  await more(page).getByRole("button", { name: "Hide amounts" }).click()
  await expect(more(page)).toBeHidden()
  expect(await hidden()).toBe(true)

  await page.reload()
  await page.getByRole("button", { name: "More" }).click()
  await more(page).getByRole("button", { name: "Show amounts" }).click()
  expect(await hidden()).toBe(false)
})

test("everybody can use every place, by day and by night", async ({ page, isMobile }) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" })
    for (const name of [...inTheBar, ...behindMore]) {
      await page.goto(addressOf(name))
      await expectPlace(page, name)
      await expectNoAxeFindings(page)
    }
    await page.getByRole("button", { name: isMobile ? "More" : "Add", exact: true }).click()
    await expect(page.getByRole("dialog")).toBeVisible()
    await expectNoAxeFindings(page)
  }
})

for (const text of ["100%", "200%"]) {
  test(`nothing scrolls sideways or is cut off with text at ${text}`, async ({
    page,
    isMobile,
  }) => {
    for (const width of isMobile ? [360, 390] : [900, 1100]) {
      await page.setViewportSize({ width, height: 844 })
      for (const name of [...inTheBar, ...behindMore]) {
        await page.goto(addressOf(name))
        await page.evaluate((size) => {
          document.documentElement.style.fontSize = size
        }, text)
        await expectPlace(page, name)
        expect(await widthOf(page), `${name} at ${width}`).toBeLessThanOrEqual(width)
        const cut = await navigation(page)
          .getByRole("link")
          .evaluateAll((links) =>
            links
              .filter((link) => link.scrollWidth > link.clientWidth)
              .map((link) => link.textContent),
          )
        expect(cut, `at ${width}`).toEqual([])
      }
    }
  })
}

for (const text of ["100%", "200%"]) {
  test(`the bar covers nothing that the keys reach with text at ${text}`, async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, "a desktop has no bar over the page")
    const covered: string[] = []
    // What ends up under the bar depends on where the page is cut off.
    for (const height of [600, 620, 640, 660]) {
      await page.setViewportSize({ width: 360, height })
      await page.goto("/settings")
      // The last that arrives, and it makes the page longer.
      await expect(page.getByRole("link", { name: /0 accounts/ })).toBeVisible()
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = size
      }, text)
      for (let reached = 0; ; reached += 1) {
        await page.keyboard.press("Tab")
        const at = await navigation(page).evaluate((bar) => {
          const element = document.activeElement
          if (element === null || element === document.body || bar.contains(element)) return null
          const below = element.getBoundingClientRect().bottom - bar.getBoundingClientRect().top
          return { name: element.textContent, below: Math.round(below) }
        })
        if (at === null) {
          expect(reached).toBeGreaterThan(5)
          break
        }
        if (at.below > 0) covered.push(`${at.name} by ${at.below} at ${height}`)
      }
    }
    expect(covered).toEqual([])
  })
}

test("the first Tab on a desktop offers to skip the navigation", async ({ page, isMobile }) => {
  test.skip(isMobile, "on a phone the navigation comes after the page")
  await page.goto("/money")
  await expectPlace(page, "Money")
  await page.keyboard.press("Tab")
  const skip = page.getByRole("link", { name: "Skip to the page" })
  await expect(skip).toBeFocused()
  await expect(skip).toBeInViewport()
  await page.keyboard.press("Enter")
  await expect(page.locator("#content")).toBeFocused()
})

test("a notch covers nothing, whichever way the phone is held", async ({ page, isMobile }) => {
  test.skip(!isMobile, "a desktop has no notch")
  const browser = await page.context().newCDPSession(page)
  const held = [
    { width: 390, height: 844, insets: { top: 59, right: 0, bottom: 34, left: 0 } },
    { width: 844, height: 390, insets: { top: 0, right: 59, bottom: 21, left: 59 } },
    // Wide enough for the side navigation.
    { width: 932, height: 430, insets: { top: 0, right: 59, bottom: 21, left: 59 } },
  ]
  for (const { width, height, insets } of held) {
    await page.setViewportSize({ width, height })
    await browser.send("Emulation.setSafeAreaInsetsOverride", { insets })
    await page.goto("/documents")
    await expectPlace(page, "Documents")
    // Down to the end, where the bar could cover the page.
    await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight)
    })
    const clear = async (parts: Locator) => {
      expect(await parts.count()).toBeGreaterThan(3)
      for (const part of await parts.all()) {
        const box = await part.boundingBox()
        const about = `${await part.evaluate((element) => element.outerHTML.slice(0, 90))} at ${width}`
        expect(box?.x, about).toBeGreaterThanOrEqual(insets.left)
        expect((box?.x ?? 0) + (box?.width ?? 0), about).toBeLessThanOrEqual(width - insets.right)
        expect(box?.y, about).toBeGreaterThanOrEqual(insets.top)
      }
    }
    await clear(
      page.locator("nav a:visible, nav button:visible, main h1, main p, main button:visible"),
    )
    if (width >= 900) continue
    await page.getByRole("button", { name: "More" }).click()
    await expect(more(page)).toBeVisible()
    await clear(more(page).locator("h2, a, svg"))
  }
})

test("a phone can keep it on its Home Screen and open it full screen", async ({
  page,
  request,
}) => {
  await page.goto("/")
  const attribute = (selector: string, name: string) =>
    page.locator(`head > ${selector}`).getAttribute(name)

  expect(await attribute("meta[name=viewport]", "content")).toContain("viewport-fit=cover")
  expect(await attribute("meta[name=mobile-web-app-capable]", "content")).toBe("yes")
  expect(await attribute("meta[name=apple-mobile-web-app-title]", "content")).toBe("Tracker")
  for (const [scheme, theme] of [
    ["light", "day"],
    ["dark", "night"],
  ] as const) {
    const colour = await attribute(
      `meta[name=theme-color][media="(prefers-color-scheme: ${scheme})"]`,
      "content",
    )
    expect(colour).toBe(token("background", { theme }))
  }

  const manifest = (await (
    await request.get((await attribute("link[rel=manifest]", "href")) ?? "")
  ).json()) as { icons: { src: string; type: string }[] }
  expect(manifest).toMatchObject({
    name: "Personal tracker",
    short_name: "Tracker",
    start_url: "/",
    display: "standalone",
    background_color: token("background", { theme: "day" }),
  })
  const icons = [
    ...manifest.icons.map(({ src }) => src),
    (await attribute("link[rel=icon]", "href")) ?? "",
    (await attribute("link[rel=apple-touch-icon]", "href")) ?? "",
  ]
  expect(icons.length).toBeGreaterThan(3)
  for (const icon of icons) {
    const response = await request.get(icon)
    expect(response.status(), icon).toBe(200)
    expect(response.headers()["content-type"], icon).toMatch(/^image\//)
  }
})
