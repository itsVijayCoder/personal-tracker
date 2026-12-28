import { readFile } from "node:fs/promises"
import type { Page } from "@playwright/test"
import { entryRow } from "../fixtures/lists"
import { insertEntries, readLists } from "../helpers/lists"
import { expectNothingSideways, look } from "../helpers/look"
import { becomeOwner, setUpMoney } from "../helpers/set-up"
import { expect, expectRefusals, test } from "../helpers/story"

/* Ravi takes all he has with him, with a real passkey and a real download. */

test.use({ stage: "nobody" })

const state = process.env.E2E_STATE ?? ""
const problem = (page: Page) => page.getByRole("main").getByRole("alert").filter({ hasText: /./ })

async function save(page: Page, name: string) {
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name }).click()
  const file = await download
  return { name: file.suggestedFilename(), text: await readFile(await file.path(), "utf8") }
}

test("everything can be taken along, and only with the finger", async ({
  page,
  isMobile,
  problems,
}) => {
  const { fingerprint } = await becomeOwner(page)
  await setUpMoney(page)
  // More than one page of them.
  const { accounts, categories } = await readLists(page)
  const of = {
    accountId: accounts[0]?.id ?? "",
    categoryId: categories.find(({ name }) => name === "Food")?.id ?? "",
  }
  const count = 1_000
  await insertEntries(
    state,
    Array.from({ length: count }, (_, index) =>
      entryRow(`Lunch ${index}`, { ...of, note: 'With Meena, "again" 🥗' }),
    ),
  )
  // Setting up leaves a check that is still fresh. Here it is long over.
  await page.context().clearCookies({ name: "__Host-grant" })

  await page.goto("/settings")
  await page.getByRole("link", { name: /^Your data/ }).click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your data")
  await expect(page.getByRole("button", { name: "Save a full copy" })).toBeVisible()
  await look(page, "your-data")
  await expectNothingSideways(page, isMobile)

  await fingerprint.recognises(false)
  await page.getByRole("button", { name: "Save a full copy" }).click()
  await expect(problem(page)).toBeVisible()
  await look(page, "your-data-refused")
  await fingerprint.recognises(true)

  const sheet = await save(page, "Save a spreadsheet")
  expect(sheet.name).toBe("entries-2026-12-25.csv")
  const lines = sheet.text.trimEnd().split("\r\n")
  expect(lines).toHaveLength(count + 1)
  expect(lines[1]).toBe(
    '2026-12-21,Expense,200.00,"Bank account","","Food","","With Meena, ""again"" 🥗"',
  )
  await expect(page.getByText("Your spreadsheet is ready")).toBeVisible()
  await expect(problem(page)).toHaveCount(0)

  const copy = await save(page, "Save a full copy")
  expect(copy.name).toBe("personal-tracker-2026-12-25.json")
  const { tables } = JSON.parse(copy.text) as { tables: Record<string, unknown[]> }
  expect(tables.transactions).toHaveLength(count)
  expect(tables.accounts).toHaveLength(accounts.length)
  await expect(page.getByText("Your full copy is ready")).toBeVisible()
  // The server asked for the finger each time.
  expectRefusals(problems, 403)
})
