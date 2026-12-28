import { QueryClientProvider } from "@tanstack/react-query"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { makeQueryClient } from "@/client/query-client"
import { useNotice } from "@/client/stores/notice"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { fakeServer, refuse } from "../../../../tests/helpers/fake-server"
import { show } from "../../../../tests/helpers/show"
import { readSettings, settingsContracts, type SettingGroup, type Settings } from "../domain"
import { SettingsGroup } from "."

const { get, save } = settingsContracts
let server: ReturnType<typeof fakeServer>
const initial = readSettings(settingsRow())
let stored: Settings

const open = (group: SettingGroup = "look") => {
  show(
    <QueryClientProvider client={makeQueryClient()}>
      <SettingsGroup group={group} />
    </QueryClientProvider>,
  )
}
const hide = page.getByRole("switch", { name: "Hide amounts" })
const option = (name: string) => page.getByRole("radio", { name, exact: true })
const message = () => useNotice.getState().notice?.message

beforeEach(() => {
  stored = initial
  useNotice.setState({ notice: null })
  server = fakeServer()
  server.on(get, () => stored)
  server.on(save, ({ key, value }) => {
    stored = { ...stored, [key]: value }
    return { settings: stored, changeId: crypto.randomUUID() }
  })
})
afterEach(() => vi.unstubAllGlobals())

it("shows what is chosen", async () => {
  stored = { ...initial, theme: "night", sign: "", hidden: true }
  open()
  await expect.element(option("Night")).toBeChecked()
  await expect.element(option("Auto")).not.toBeChecked()
  await expect.element(page.getByRole("radio", { name: "None" })).toBeChecked()
  await expect.element(hide).toBeChecked()
})

it("changes a choice that is a number", async () => {
  open("privacy")
  await expect.element(option("1 min")).toBeChecked()
  await userEvent.click(option("5 min"))
  await expect.element(option("5 min")).toBeChecked()
  await vi.waitFor(() => {
    expect(stored.lockAfter).toBe(5)
  })
})

it("changes a switch with the keyboard", async () => {
  open()
  await expect.element(hide).not.toBeChecked()
  hide.element().focus()
  await userEvent.keyboard(" ")
  await expect.element(hide).toBeChecked()
  await expect.poll(message).toBe("Hide amounts: on")
  expect(server.asked(save)).toEqual([{ key: "hidden", value: true }])
})

it("changes a choice with the keyboard", async () => {
  open()
  await expect.element(option("Auto")).toBeChecked()
  option("Auto").element().focus()
  await userEvent.keyboard("{ArrowRight}")
  await expect.element(option("Day")).toBeChecked()
  await expect.poll(message).toBe("Theme: Day")
  expect(server.asked(save)).toEqual([{ key: "theme", value: "day" }])
})

it("offers a colour as itself, with its name", async () => {
  open()
  const skies = page.getByRole("radiogroup", { name: "Sky" })
  await expect.element(skies.getByRole("radio", { name: "Blue" })).toBeChecked()
  await userEvent.click(skies.getByRole("radio", { name: "Sea" }))
  await expect.poll(message).toBe("Sky: Sea")
  expect(server.asked(save)).toEqual([{ key: "sky", value: "sea" }])
  expect(skies.element().querySelectorAll("[data-sky]")).toHaveLength(4)
})

it("does not say what is chosen before it knows", async () => {
  server.on(get, () => new Promise(() => undefined))
  open()
  await expect.element(page.getByText("Theme")).toBeVisible()
  expect(page.getByRole("radio").elements()).toEqual([])
  expect(page.getByRole("switch").elements()).toEqual([])
})

it("shows no old choice when it cannot be read again after Undo", async () => {
  open()
  await userEvent.click(hide)
  await expect.poll(message).toBe("Hide amounts: on")
  await expect.poll(() => server.asked(get)).toHaveLength(2)
  server.on(settingsContracts.undo, () => ({ changeId: null }))
  server.on(get, () => refuse("rule", "Not today."))
  const { notice } = useNotice.getState()
  if (notice?.kind === "stored") notice.onUndo?.()
  await expect.element(page.getByRole("alert")).toHaveTextContent("Not today.")
  expect(page.getByRole("switch").elements()).toEqual([])
})

it("says when the settings cannot be read, and tries again", async () => {
  server.on(get, () => refuse("rule", "Not today."))
  open()
  await expect.element(page.getByRole("alert")).toHaveTextContent("Not today.")
  server.on(get, () => stored)
  await userEvent.click(page.getByRole("button", { name: "Try again" }))
  await expect.element(option("Auto")).toBeChecked()
})
