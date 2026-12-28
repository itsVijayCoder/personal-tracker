import { QueryClientProvider } from "@tanstack/react-query"
import { afterEach, expect, it, vi } from "vitest"
import { page } from "vitest/browser"
import { makeQueryClient } from "@/client/query-client"
import {
  accountRow,
  categoryOf,
  categoryRow,
  checkRow,
  personRow,
  startCategories,
  startTypes,
} from "../../../../tests/fixtures/lists"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { fakeServer, refuse } from "../../../../tests/helpers/fake-server"
import { moneyServer } from "../../../../tests/helpers/money-server"
import { show } from "../../../../tests/helpers/show"
import { openMoney } from "../../../../tests/memory/money-app"
import { readSettings, settingsContracts } from "../domain"
import { SettingsList } from "."

afterEach(() => vi.unstubAllGlobals())
const open = () => {
  show(
    <QueryClientProvider client={makeQueryClient()}>
      <SettingsList />
    </QueryClientProvider>,
  )
}
const row = page.getByRole("link", { name: /^Privacy and lock/ })

it.each([
  [0, "Privacy and lock Locks at once"],
  [1, "Privacy and lock Locks after 1 minute"],
  [5, "Privacy and lock Locks after 5 minutes"],
] as const)("says after how long it locks: %s", async (lockAfter, words) => {
  fakeServer().on(settingsContracts.get, () => ({ ...readSettings(settingsRow()), lockAfter }))
  open()
  await expect.element(row).toHaveTextContent(words)
  await expect.element(row).toHaveAttribute("href", "/settings/privacy")
})

it.each([
  [{}, "Look Auto, blue sky"],
  [{ theme: "night", sky: "sea" }, "Look Night, sea sky"],
] as const)("says how the app looks: %o", async (chosen, words) => {
  fakeServer().on(settingsContracts.get, () => ({ ...readSettings(settingsRow()), ...chosen }))
  open()
  const look = page.getByRole("link", { name: /^Look/ })
  await expect.element(look).toHaveTextContent(words)
  await expect.element(look).toHaveAttribute("href", "/settings/look")
})

it("says how many accounts and categories there are", async () => {
  const app = await openMoney({
    accountTypes: startTypes,
    accounts: [
      accountRow("Main bank"),
      accountRow("Old wallet", { position: 1, closedAt: 1 }),
      personRow("Meena"),
    ],
    balanceChecks: ["Main bank", "Old wallet", "Meena"].map((name) => checkRow(name, 0)),
    categories: [
      ...startCategories,
      categoryRow("Pets", { hidden: true }),
      categoryRow("Lunch", { parentId: categoryOf("Food").id }),
    ],
  })
  moneyServer(app).on(settingsContracts.get, () => readSettings(settingsRow()))
  open()
  const money = page.getByRole("link", { name: /^Money/ })
  await expect.element(money).toHaveTextContent("Money 1 account, 17 categories")
  await expect.element(money).toHaveAttribute("href", "/settings/money")
})

it("leads to the page about the data", async () => {
  fakeServer().on(settingsContracts.get, () => readSettings(settingsRow()))
  open()
  const data = page.getByRole("link", { name: /^Your data/ })
  await expect.element(data).toHaveTextContent("Your data Save a copy")
  await expect.element(data).toHaveAttribute("href", "/settings/data")
})

it("leads there also when nobody knows what is chosen, and claims nothing", async () => {
  const server = fakeServer()
  server.on(settingsContracts.get, () => refuse("rule", "Not now."))
  open()
  await vi.waitFor(() => {
    expect(server.asked(settingsContracts.get)).toHaveLength(1)
  })
  await expect.element(row).toHaveTextContent("Privacy and lock")
})
