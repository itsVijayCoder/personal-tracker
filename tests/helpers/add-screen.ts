import type { Page } from "@playwright/test"
import { readLists } from "./lists"
import { expect } from "./story"

/* What stories do on the Add screen. */

export const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", typeof name === "string" ? { name, exact: true } : { name })
/** A category, or one of the kinds at the top. */
export const choice = (page: Page, name: string) => page.getByRole("radio", { name, exact: true })
export const field = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true })
export const add = (page: Page) => page.getByRole("dialog", { name: "Add", exact: true })
export const type = async (page: Page, keys: string) => {
  for (const key of keys) await button(page, key).click()
}
export const openAdd = async (page: Page) => {
  await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Add" }).click()
  await expect(field(page, "Amount")).toBeVisible()
}
/** What an account holds, or what is open with a person. */
export const balanceOf = async (page: Page, name: string) => {
  const { accounts, people } = await readLists(page)
  return [...accounts, ...people].find((one) => one.name === name)?.balance
}
