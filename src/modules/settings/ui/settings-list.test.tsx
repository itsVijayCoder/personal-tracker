import { QueryClientProvider } from "@tanstack/react-query"
import { afterEach, expect, it, vi } from "vitest"
import { page } from "vitest/browser"
import { makeQueryClient } from "@/client/query-client"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { fakeServer, refuse } from "../../../../tests/helpers/fake-server"
import { show } from "../../../../tests/helpers/show"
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

it("leads there also when nobody knows what is chosen, and claims nothing", async () => {
  const server = fakeServer()
  server.on(settingsContracts.get, () => refuse("rule", "Not now."))
  open()
  await vi.waitFor(() => {
    expect(server.asked(settingsContracts.get)).toHaveLength(1)
  })
  await expect.element(row).toHaveTextContent("Privacy and lock")
})
