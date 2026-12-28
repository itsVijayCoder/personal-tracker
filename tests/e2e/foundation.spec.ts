import { readPages } from "../../scripts/pages.mjs"
import { expectNoAxeFindings } from "../helpers/axe"
import { expect, test } from "../helpers/story"

test("the page opens, asks the app and says what it knows", async ({ page }) => {
  const response = await page.goto("/")
  expect(response?.headers()["content-security-policy"]).toContain("script-src 'self' 'sha256-")
  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible()
  await expect(page.getByText("Not known yet")).toBeVisible()
  await expectNoAxeFindings(page)
})

test("the page says so when the app cannot be reached, and tries again", async ({
  page,
  problems,
}) => {
  await page.route("/api/home", (route) => route.abort())
  await page.goto("/")
  await expect(page.getByRole("main").getByRole("alert")).toContainText("cannot be reached")
  await expectNoAxeFindings(page)
  // It asks three times before it says so.
  const failed: unknown = expect.stringContaining("Failed to load resource")
  expect(problems.splice(0)).toEqual([failed, failed, failed])

  await page.unroute("/api/home")
  await page.getByRole("button", { name: "Try again" }).click()
  await expect(page.getByText("Not known yet")).toBeVisible()
})

test("an unknown address shows the 404 page, and the Worker does not run", async ({
  page,
  problems,
}) => {
  const response = await page.goto("/nothing/here?q=1")
  expect(response?.status()).toBe(404)
  // The Worker answers in JSON, so a page means that it was not asked.
  expect(response?.headers()["content-type"]).toContain("text/html")
  await expect(page.getByRole("heading", { name: "There is nothing here" })).toBeVisible()
  await expectNoAxeFindings(page)
  expect(problems.splice(0)).toEqual([expect.stringContaining("404")])

  await page.getByRole("link", { name: "Go to the start" }).click()
  await expect(page.getByText("Not known yet")).toBeVisible()
})

test("the 404 page refuses a foreign script at any address", async ({ page, problems }) => {
  await page.goto("/nothing/here")
  const refused = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        document.addEventListener("securitypolicyviolation", (event) => {
          resolve(event.effectiveDirective)
        })
        const script = document.createElement("script")
        script.textContent = "window.stolen = true"
        document.body.append(script)
      }),
  )
  expect(refused).toBe("script-src-elem")
  expect(problems.splice(0)).toHaveLength(2)
})

test("an address with capital letters leads to its page", async ({ page, problems }) => {
  await page.goto("/Index?q=1")
  await expect(page.getByText("Not known yet")).toBeVisible()
  expect(new URL(page.url()).search).toBe("?q=1")
  expect(problems.splice(0)).toEqual([expect.stringContaining("404")])
})

test("every page keeps its policy with a query and with a slash at the end", async ({
  request,
}) => {
  const pages = readPages("out")
  expect(pages.length).toBeGreaterThan(0)
  for (const { address } of pages) {
    for (const written of [address, `${address}?q=1`, `${address.replace(/\/$/, "")}/?q=1`]) {
      const response = await request.get(written)
      expect(response.status(), written).toBe(200)
      const policies = response.headersArray().filter(({ name }) => /^content-sec/i.test(name))
      expect(policies, written).toHaveLength(1)
      expect(policies[0]?.value, written).toMatch(/^default-src 'self'; script-src 'self' 'sha256-/)
    }
  }
})
