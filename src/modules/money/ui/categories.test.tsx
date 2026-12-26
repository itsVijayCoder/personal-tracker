import { QueryClientProvider } from "@tanstack/react-query"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { makeQueryClient } from "@/client/query-client"
import { useNotice } from "@/client/stores/notice"
import {
  accountRow,
  categoryOf,
  categoryRow,
  checkRow,
  entryRow,
  itemRow,
  startCategories,
  startTypes,
} from "../../../../tests/fixtures/lists"
import { moneyServer } from "../../../../tests/helpers/money-server"
import { device, show } from "../../../../tests/helpers/show"
import { type MoneyApp, openMoney } from "../../../../tests/memory/money-app"
import { moneyContracts as routes } from "../domain"
import { CategoryList } from "."

/* The screen with the real use cases behind it, on tables in memory. */

let app: MoneyApp
let server: ReturnType<typeof moneyServer>

const button = (name: string | RegExp) =>
  page.getByRole("button", typeof name === "string" ? { name, exact: true } : { name })
const press = (name: string | RegExp) => userEvent.click(button(name))
const field = (name: string) => page.getByRole("textbox", { name, exact: true })
const smaller = field("Smaller categories inside it")
const notice = () => useNotice.getState().notice?.message
const rows = () =>
  page
    .getByRole("listitem")
    .elements()
    .map((row) => row.textContent.replace(/\s+/g, " ").trim())
const find = async (name: string) => (await app.lists()).categories.find((one) => one.name === name)

beforeEach(async () => {
  useNotice.setState({ notice: null })
  await device({ "prefers-reduced-motion": "reduce" })
  const { id: parentId } = categoryOf("Food")
  const lunch = categoryRow("Lunch", { parentId })
  const snacks = categoryRow("Snacks", { parentId, position: 2 })
  app = await openMoney({
    accountTypes: startTypes,
    accounts: [accountRow("Main bank")],
    balanceChecks: [checkRow("Main bank", 0)],
    categories: [
      ...startCategories,
      lunch,
      categoryRow("Coffee", { parentId, position: 1 }),
      snacks,
      categoryRow("Pets", { position: 10, hidden: true }),
    ],
    items: [
      itemRow("Canteen", { categoryId: lunch.id }),
      itemRow("House rent", { categoryId: categoryOf("House").id }),
    ],
    transactions: Array.from({ length: 60 }, (_, index) =>
      entryRow(`Snack ${String(index)}`, { categoryId: snacks.id }),
    ),
  })
  server = moneyServer(app)
  show(
    <QueryClientProvider client={makeQueryClient()}>
      <CategoryList />
    </QueryClientProvider>,
  )
  await expect.element(button(/^House/)).toBeVisible()
})
afterEach(() => {
  vi.unstubAllGlobals()
})

it("shows expense and income apart, with what is inside", async () => {
  expect(rows()).toContain("Food Lunch, Coffee, Snacks")
  expect(rows()).toContain("Travel No smaller categories")
  expect(rows()).toContain("Pets Hidden")
  expect(rows()).toHaveLength(11)

  await userEvent.click(page.getByRole("radio", { name: "Income" }))
  expect(rows()).toHaveLength(7)
  expect(rows()[0]).toBe("Salary Counts as income")
})

it("adds one with smaller ones inside, also the one that is still in the field", async () => {
  await press("New category")
  await userEvent.fill(field("Name"), "Garden")
  await userEvent.fill(smaller, "Plants")
  await userEvent.keyboard("{Enter}")
  await userEvent.fill(smaller, "Tools")
  await userEvent.click(page.getByRole("radio", { name: "Flag" }))
  await press("Add category")
  await expect.element(button(/^Garden\s*Plants, Tools/)).toBeVisible()
  await expect.poll(notice).toBe("Garden added")
  expect(await find("Garden")).toMatchObject({ icon: "flag", kind: "out" })
  const names = (await app.lists()).categories
    .filter(({ kind, parentId }) => kind === "out" && parentId === null)
    .map(({ name }) => name)
  expect(names.indexOf("Garden"), "in front of Other").toBe(names.indexOf("Other") - 1)
})

it("adds one for income, which has no smaller ones", async () => {
  await userEvent.click(page.getByRole("radio", { name: "Income" }))
  await press("New category")
  await expect.element(page.getByRole("dialog", { name: "New income category" })).toBeVisible()
  expect(smaller.elements()).toHaveLength(0)
  await userEvent.fill(field("Name"), "Rent received")
  await press("Add category")
  await expect.poll(notice).toBe("Rent received added")
  expect(await find("Rent received")).toMatchObject({ kind: "in" })
})

it("says what is wrong, and keeps the form open", async () => {
  await press("New category")
  await press("Add category")
  await expect.element(page.getByText("Give it a name.")).toBeVisible()
  await userEvent.fill(field("Name"), " food")
  await expect.element(page.getByText("You already have a category with that name.")).toBeVisible()
  await userEvent.fill(field("Name"), "Garden")
  for (const name of ["Plants", "plants"]) {
    await userEvent.fill(smaller, name)
    await userEvent.keyboard("{Enter}")
  }
  await expect.element(page.getByText("Two smaller categories have one name.")).toBeVisible()
  await press("Add category")
  expect(server.asked(routes.saveCategory)).toEqual([])
  await press("Remove plants")
  await press("Add category")
  await expect.poll(notice).toBe("Garden added")
})

it("says first where the entries of a smaller one go when it is removed", async () => {
  await press(/^Food/)
  await press("Remove Coffee")
  expect(page.getByText(/^Used/).elements()).toHaveLength(0)
  await press("Remove Lunch")
  await expect.element(page.getByText("Lunch is used once. That goes to Food.")).toBeVisible()
  await press("Remove Snacks")
  const often = page.getByText(/Snacks is used 50 times or more\. Those go to Food\.$/)
  await expect.element(often).toBeVisible()
  await press("Save changes")
  await expect.element(button(/^Food\s*No smaller categories/)).toBeVisible()
  await expect.poll(notice).toBe("Category saved")
  expect(await find("Food")).toMatchObject({ uses: 51 })
})

it("hides one that is used, deletes one that is not, and never Other", async () => {
  await press(/^House/)
  await press("Hide this category")
  await expect.element(button(/^House\s*Hidden/)).toBeVisible()
  await expect.poll(notice).toBe("Category hidden. Its entries are kept")

  await press(/^House/)
  await press("Show it again")
  await expect.poll(notice).toBe("Category shown again")

  await press(/^Fun/)
  await press("Delete this category")
  await expect.poll(notice).toBe("Category deleted")
  expect(await find("Fun")).toBeUndefined()

  await press(/^Other/)
  await expect.element(page.getByRole("dialog", { name: "Edit category" })).toBeVisible()
  expect(button(/this category$/).elements()).toHaveLength(0)
})

it("offers to bring back a hidden one of the same name", async () => {
  await press("New category")
  await userEvent.fill(field("Name"), "pets")
  await expect.element(page.getByText("You hid Pets.")).toBeVisible()
  await press("Show it again")
  await expect.poll(notice).toBe("Category shown again")
  expect(await find("Pets")).toMatchObject({ hidden: false })
})

it("orders each kind for itself", async () => {
  await press("Reorder")
  await press("Move House down")
  // Leaving for the other list stores what was moved in this one.
  await userEvent.click(page.getByRole("radio", { name: "Income" }))
  await expect.poll(notice).toBe("New order saved")
  await press("Reorder")
  await press("Move Salary down")
  await press("Done")
  await expect.poll(() => server.asked(routes.reorder).length).toBe(2)
  await expect
    .poll(async () => {
      const { categories } = await app.lists()
      const first = (kind: string) =>
        categories.find((one) => one.kind === kind && one.parentId === null)?.name
      return [first("out"), first("in")]
    })
    .toEqual(["Food", "Freelance"])
})
