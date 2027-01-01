import { QueryClientProvider } from "@tanstack/react-query"
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime"
import type { ComponentProps, ReactNode } from "react"
import { afterEach, beforeEach, expect, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { makeQueryClient } from "../../src/client/query-client"
import { forgetGoals } from "../../src/client/stores/asked-goals"
import { clearSearch } from "../../src/client/stores/entry-search"
import { closeEntry, openEntry } from "../../src/client/stores/entry"
import { useNotice } from "../../src/client/stores/notice"
import { setPreferences } from "../../src/components/preferences/preferences"
import { EntryButtons, EntryScreen } from "../../src/modules/entry/ui"
import { type EntryInput, type EntryKind, moneyContracts } from "../../src/modules/money/domain"
import {
  accountRow,
  cardRow,
  categoryOf,
  categoryRow,
  checkRow,
  idOf,
  personRow,
  startCategories,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { settingsRow } from "../fixtures/settings"
import { type MoneyApp, openMoney } from "../memory/money-app"
import type { Start } from "../memory/world"
import { moneyServer } from "./money-server"
import { device, show } from "./show"

/* The screen with the real use cases behind it, on tables in memory. */

const inside = {
  accountTypes: startTypes,
  accounts: [
    accountRow("Main bank", { colour: "blue" }),
    cardRow("Everyday card", { position: 1 }),
    accountRow("Cash", { position: 2, typeId: typeOf("Cash").id }),
    accountRow("Bike loan", { position: 3, typeId: typeOf("Loan").id }),
    accountRow("Savings", { position: 4, typeId: typeOf("Savings").id }),
    personRow("Ravi"),
  ],
  balanceChecks: [
    checkRow("Main bank", 31_221_00),
    checkRow("Everyday card", -1_801_00),
    checkRow("Cash", 500_00),
    checkRow("Bike loan", 0),
    checkRow("Savings", 0),
    checkRow("Ravi", 800_00),
  ],
  categories: [...startCategories, categoryRow("Lunch", { parentId: categoryOf("Food").id })],
  settings: [
    settingsRow({ payAccountId: idOf("Everyday card"), incomeAccountId: idOf("Main bank") }),
  ],
}

/** What is behind the screen, made anew for each test. */
export const behind = {} as {
  app: MoneyApp
  server: ReturnType<typeof moneyServer>
  client: ReturnType<typeof makeQueryClient>
  /** The pages that something other than a link opened. */
  went: string[]
}

export const button = (name: string | RegExp) =>
  page.getByRole("button", typeof name === "string" ? { name, exact: true } : { name })
export const press = (name: string | RegExp) => userEvent.click(button(name))
export const category = (name: string) => page.getByRole("radio", { name, exact: true })
export const pick = (name: string) => userEvent.click(category(name))
export const field = (name: string) => page.getByRole("textbox", { name, exact: true })
export const amount = field("Amount")
export const amountIs = (text: string) => expect.poll(() => amount.query()?.textContent).toBe(text)
export const sheet = (name: string) => page.getByRole("dialog", { name, exact: true })
export const effect = () => page.getByRole("status").first()
export const message = () => useNotice.getState().notice?.message
export const saved = () => behind.server.asked(moneyContracts.saveEntry) as EntryInput[]
/** What an account holds, or what is open with a person. */
export const balance = async (name: string) => {
  const { accounts, people } = await behind.app.lists()
  return [...accounts, ...people].find((one) => one.name === name)?.balance
}
export const type = async (keys: string) => {
  for (const key of keys) await press(key)
}
export const gone = (name = "Add") => expect.element(sheet(name)).not.toBeInTheDocument()

/** Draws a part of the app with the screen behind it. */
export const open = (content: ReactNode) => {
  behind.client = makeQueryClient()
  behind.went = []
  const router = {
    push: (path: string) => {
      behind.went.push(path)
    },
    prefetch: () => undefined,
  } as unknown as ComponentProps<typeof AppRouterContext>["value"]
  show(
    <AppRouterContext value={router}>
      <QueryClientProvider client={behind.client}>
        {content}
        <EntryScreen />
      </QueryClientProvider>
    </AppRouterContext>,
  )
}
export const start = async (mode?: EntryKind) => {
  open(<EntryButtons />)
  openEntry(mode)
  await expect.element(amount).toBeVisible()
}

/** Starts what is behind the screen, with some rows of its own. */
export const putBehind = async (change: Start): Promise<void> => {
  behind.app = await openMoney({ ...inside, ...change })
  behind.server = moneyServer(behind.app)
}

/** Every test of a file gets a screen of its own, with these rows behind it. */
export function screenForEach(change: Start = {}): void {
  beforeEach(async () => {
    useNotice.setState({ notice: null })
    closeEntry()
    clearSearch()
    forgetGoals()
    setPreferences({ hidden: false })
    // A sheet is then where it belongs at once.
    await device({ "prefers-reduced-motion": "reduce" })
    await putBehind(change)
  })
  afterEach(() => {
    closeEntry()
    vi.unstubAllGlobals()
  })
}
