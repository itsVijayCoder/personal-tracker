import { QueryClientProvider } from "@tanstack/react-query"
import { useEffect } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { makeQueryClient } from "@/client/query-client"
import { useNotice } from "@/client/stores/notice"
import { Amount } from "@/components/patterns/amount"
import { setPreferences, takeStored, usePreferences } from "@/components/preferences/preferences"
import { rupees } from "@/shared/money"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { fakeServer, refuse } from "../../../../tests/helpers/fake-server"
import { show } from "../../../../tests/helpers/show"
import { readSettings, settingsContracts, type Settings } from "../domain"
import { useHideAmounts } from "."
import { useSettings } from "./use-settings"

const { get, save } = settingsContracts
let server: ReturnType<typeof fakeServer>
let stored: Settings

/** A page with a figure, on a device that follows the stored look as the app does. */
function Page() {
  const settings = useSettings()
  const data = settings.is === "there" ? settings.data : undefined
  useEffect(() => {
    if (data !== undefined) takeStored(data)
  }, [data])
  const hide = useHideAmounts()
  return (
    <>
      <p data-testid="read">{settings.is}</p>
      <Amount value={rupees(240)} />
      <button
        onClick={() => {
          hide(true)
        }}
      >
        Hide
      </button>
      <button
        onClick={() => {
          hide(false)
        }}
      >
        Show
      </button>
    </>
  )
}
const open = () => {
  show(
    <QueryClientProvider client={makeQueryClient()}>
      <Page />
    </QueryClientProvider>,
  )
}
const press = (name: string) => userEvent.click(page.getByRole("button", { name }))
const read = page.getByTestId("read")
const isHidden = () => !document.body.textContent.includes("240")
const notice = () => useNotice.getState().notice

beforeEach(() => {
  stored = readSettings(settingsRow())
  setPreferences(usePreferences.getInitialState())
  useNotice.setState({ notice: null })
  server = fakeServer()
  server.on(get, () => stored)
  server.on(save, ({ key, value }) => {
    stored = { ...stored, [key]: value }
    return { settings: stored, changeId: crypto.randomUUID() }
  })
})
afterEach(() => {
  setPreferences(usePreferences.getInitialState())
  vi.unstubAllGlobals()
})

it("hides at once, before the server has answered, and is stored for every device", async () => {
  open()
  await expect.element(read).toHaveTextContent("there")
  let answer: () => unknown = () => undefined
  server.on(save, async ({ key, value }) => {
    await new Promise<void>((resolve) => (answer = resolve))
    stored = { ...stored, [key]: value }
    return { settings: stored, changeId: crypto.randomUUID() }
  })
  await press("Hide")
  expect(isHidden()).toBe(true)
  await expect.poll(() => server.asked(save)).toEqual([{ key: "hidden", value: true }])
  answer()
  await expect.poll(() => notice()?.message).toBe("Hide amounts: on")
  expect(stored.hidden).toBe(true)
  expect(isHidden()).toBe(true)
  let isStored = true
  server.on(save, ({ value }) => {
    isStored = value === true
    return { settings: stored, changeId: crypto.randomUUID() }
  })
  await press("Show")
  expect(isHidden()).toBe(false)
  await expect.poll(() => isStored).toBe(false)
})

it("keeps them hidden on this device when that could not be stored, and says so", async () => {
  open()
  await expect.element(read).toHaveTextContent("there")
  server.on(save, () => refuse("busy", "Something else is being saved."))
  await press("Hide")
  await expect.poll(() => notice()?.kind).toBe("refused")
  // The settings are read again after it, and still say that amounts are shown.
  await expect.poll(() => server.asked(get)).toHaveLength(2)
  await expect.element(read).toHaveTextContent("there")
  expect(isHidden()).toBe(true)
})

it("is not undone by settings that were asked for before", async () => {
  let answer: () => unknown = () => undefined
  server.on(get, async () => {
    const before = stored
    await new Promise<void>((resolve) => (answer = resolve))
    return before
  })
  open()
  await expect.poll(() => server.asked(get)).toHaveLength(1)
  const late = answer
  server.on(get, () => stored)
  await press("Hide")
  late()
  await expect.poll(() => stored.hidden).toBe(true)
  await expect.element(read).toHaveTextContent("there")
  expect(isHidden()).toBe(true)
})
