import { QueryClientProvider } from "@tanstack/react-query"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { makeQueryClient } from "@/client/query-client"
import { useLock } from "@/client/stores/lock"
import { useNotice } from "@/client/stores/notice"
import { accessContracts } from "@/modules/access/domain"
import { trackedSince, twoMonths } from "../../../../tests/fixtures/two-months"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { fakeServer, refuse } from "../../../../tests/helpers/fake-server"
import { fakePasskeys, useOptions } from "../../../../tests/helpers/passkey"
import { show } from "../../../../tests/helpers/show"
import { openMemory } from "../../../../tests/memory/world"
import { ownTables, settingsContracts } from "../domain"
import { CopyRows } from "."

const { startExport, exportPage } = settingsContracts
const done = { ok: true } as const

let server: ReturnType<typeof fakeServer>
let passkeys: ReturnType<typeof fakePasskeys>
/** What the browser was given to keep. */
let saved: { name: string; text: Promise<string> }[]
let hasFresh: boolean
let mayRead: boolean

const row = (name: string) => page.getByRole("button", { name: new RegExp(`^${name}`) })
const start = () => {
  show(
    <QueryClientProvider client={makeQueryClient()}>
      <CopyRows />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 25, 9) })
  useLock.setState({ state: "open" })
  useNotice.setState({ notice: null })
  passkeys = fakePasskeys()
  hasFresh = false
  mayRead = false
  saved = []
  const files = new Map<string, Blob>()
  vi.spyOn(URL, "createObjectURL").mockImplementation((file) => {
    const address = `blob:${files.size}`
    files.set(address, file as Blob)
    return address
  })
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    const file = files.get(this.href)
    if (file !== undefined) saved.push({ name: this.download, text: file.text() })
  })
  const world = openMemory({
    ...twoMonths,
    settings: [settingsRow({ trackingSince: trackedSince })],
  })
  server = fakeServer()
  server.on(accessContracts.startFresh, () => useOptions)
  server.on(accessContracts.finishFresh, () => {
    hasFresh = true
    return done
  })
  server.on(startExport, () => {
    if (!hasFresh) return refuse("needs_fresh", "Check that it is you.")
    hasFresh = false
    mayRead = true
    return done
  })
  server.on(exportPage, async ({ table }) =>
    mayRead
      ? { revision: 7, rows: await world.rows(table), next: null }
      : refuse("needs_fresh", "Check that it is you."),
  )
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it("gives a spreadsheet of the entries after the finger, and reads no more than it needs", async () => {
  start()
  await userEvent.click(row("Save a spreadsheet"))
  await expect.poll(() => saved.map(({ name }) => name)).toEqual(["entries-2026-12-25.csv"])
  const lines = (await saved[0]?.text)?.trimEnd().split("\r\n") ?? []
  expect(lines).toHaveLength(twoMonths.transactions.length + 1)
  expect(lines[1]).toContain('"Main bank"')
  expect(passkeys.asked).toHaveLength(1)
  expect(server.asked(exportPage)).toEqual([
    { table: "accounts" },
    { table: "categories", revision: "7" },
    { table: "transactions", revision: "7" },
  ])
  expect(useNotice.getState().notice).toMatchObject({ message: "Your spreadsheet is ready" })
})

it("gives a full copy with every table, and asks for the finger each time", async () => {
  start()
  for (let times = 1; times <= 2; times++) {
    await userEvent.click(row("Save a full copy"))
    await expect.poll(() => saved.length).toBe(times)
    expect(passkeys.asked).toHaveLength(times)
  }
  expect(saved[0]?.name).toBe("personal-tracker-2026-12-25.json")
  const copy = JSON.parse((await saved[0]?.text) ?? "") as { tables: Record<string, unknown[]> }
  expect(Object.keys(copy.tables)).toEqual([...ownTables])
  expect(copy.tables.accounts).toEqual(twoMonths.accounts)
  expect(useNotice.getState().notice).toMatchObject({ message: "Your full copy is ready" })
})

it("says that whoever has the file can read it", async () => {
  start()
  await expect.element(page.getByText(/^Whoever has the file can read it/)).toBeVisible()
})

it("says that it is at work, and makes one file at a time", async () => {
  let goOn: () => void = () => undefined
  server.on(startExport, async () => {
    await new Promise<void>((resolve) => {
      goOn = resolve
    })
    mayRead = true
    return done
  })
  start()
  await userEvent.click(row("Save a spreadsheet"))
  await expect
    .element(page.getByRole("button", { name: /^Save a spreadsheet.*Reading/ }))
    .toBeVisible()
  await expect.element(page.getByRole("button", { name: /^Save a full copy.*JSON/ })).toBeVisible()
  ;(row("Save a full copy").element() as HTMLElement).click()
  ;(row("Save a spreadsheet").element() as HTMLElement).click()
  goOn()
  await expect.poll(() => saved.length).toBe(1)
  await expect.element(page.getByRole("button", { name: /^Save a spreadsheet.*CSV/ })).toBeVisible()
  expect(server.asked(startExport)).toHaveLength(1)
})

it("gives no file without the finger, and can be tried again", async () => {
  passkeys.refuse("NotAllowedError")
  start()
  await userEvent.click(row("Save a full copy"))
  await expect.element(page.getByRole("alert")).not.toBeEmptyDOMElement()
  expect(server.asked(exportPage)).toEqual([])
  expect(saved).toEqual([])
  passkeys.refuse(undefined)
  await userEvent.click(row("Save a full copy"))
  await expect.poll(() => saved.length).toBe(1)
  await expect.element(page.getByRole("alert")).toBeEmptyDOMElement()
})

it("gives no file while the data does not stop changing, and says so", async () => {
  server.on(exportPage, ({ revision }) =>
    revision === undefined
      ? { revision: 7, rows: [], next: null }
      : refuse("conflict", "Something was changed while this was read."),
  )
  start()
  await userEvent.click(row("Save a spreadsheet"))
  await expect
    .element(page.getByRole("alert"))
    .toHaveTextContent("Something is still changing your data. Try again in a minute.")
  expect(saved).toEqual([])
})

it("gives no file to a page that was left meanwhile", async () => {
  let goOn: () => void = () => undefined
  server.on(exportPage, async () => {
    await new Promise<void>((resolve) => {
      goOn = resolve
    })
    return { revision: 7, rows: [], next: null }
  })
  start()
  await userEvent.click(row("Save a spreadsheet"))
  await expect.poll(() => server.asked(exportPage).length).toBe(1)
  show(null)
  goOn()
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(server.asked(exportPage)).toHaveLength(1)
  expect(saved).toEqual([])
})

it("shows the lock when the app was locked meanwhile", async () => {
  server.on(exportPage, () => refuse("locked", "The app is locked."))
  start()
  await userEvent.click(row("Save a spreadsheet"))
  await expect.poll(() => useLock.getState().state).toBe("locked")
  expect(saved).toEqual([])
})
