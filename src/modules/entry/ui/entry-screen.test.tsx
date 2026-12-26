import { QueryClientProvider } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { closeApp } from "@/client/changes"
import { makeQueryClient } from "@/client/query-client"
import { closeEntry, openEntry, useEntryScreen } from "@/client/stores/entry"
import { useNotice } from "@/client/stores/notice"
import { setPreferences } from "@/components/preferences/preferences"
import { moneyContracts as routes } from "@/modules/money/domain"
import { timelineContracts } from "@/modules/timeline/domain"
import {
  accountRow,
  cardRow,
  categoryOf,
  categoryRow,
  checkRow,
  idOf,
  startCategories,
  startTypes,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { refuse } from "../../../../tests/helpers/fake-server"
import { moneyServer } from "../../../../tests/helpers/money-server"
import { device, show } from "../../../../tests/helpers/show"
import { type MoneyApp, openMoney } from "../../../../tests/memory/money-app"
import { EntryButtons, EntryScreen } from "."

/* The screen with the real use cases behind it, on tables in memory. */

const inside = {
  accountTypes: startTypes,
  accounts: [
    accountRow("Main bank", { colour: "blue" }),
    cardRow("Everyday card", { position: 1 }),
    accountRow("Cash", { position: 2, typeId: typeOf("Cash").id }),
    accountRow("Bike loan", { position: 3, typeId: typeOf("Loan").id }),
  ],
  balanceChecks: [
    checkRow("Main bank", 31_221_00),
    checkRow("Everyday card", -1_801_00),
    checkRow("Cash", 500_00),
    checkRow("Bike loan", 0),
  ],
  categories: [...startCategories, categoryRow("Lunch", { parentId: categoryOf("Food").id })],
  settings: [
    settingsRow({ payAccountId: idOf("Everyday card"), incomeAccountId: idOf("Main bank") }),
  ],
}

let app: MoneyApp
let server: ReturnType<typeof moneyServer>
let client: ReturnType<typeof makeQueryClient>

const button = (name: string | RegExp) =>
  page.getByRole("button", typeof name === "string" ? { name, exact: true } : { name })
const press = (name: string | RegExp) => userEvent.click(button(name))
const category = (name: string) => page.getByRole("radio", { name, exact: true })
const pick = (name: string) => userEvent.click(category(name))
const field = (name: string) => page.getByRole("textbox", { name, exact: true })
const amount = field("Amount")
const amountIs = (text: string) => expect.poll(() => amount.query()?.textContent).toBe(text)
const sheet = (name: string) => page.getByRole("dialog", { name, exact: true })
const effect = () => page.getByRole("status").first()
const message = () => useNotice.getState().notice?.message
const saved = () => server.asked(routes.saveEntry) as { id: string; amount: number }[]
const balance = async (name: string) => (await app.account(name)).balance
const type = async (keys: string) => {
  for (const key of keys) await press(key)
}
const gone = (name = "Add") => expect.element(sheet(name)).not.toBeInTheDocument()

const start = async (mode?: "out" | "in") => {
  client = makeQueryClient()
  show(
    <QueryClientProvider client={client}>
      <EntryButtons />
      <EntryScreen />
    </QueryClientProvider>,
  )
  openEntry(mode)
  await expect.element(amount).toBeVisible()
}

beforeEach(async () => {
  useNotice.setState({ notice: null })
  closeEntry()
  setPreferences({ hidden: false })
  // A sheet is then where it belongs at once.
  await device({ "prefers-reduced-motion": "reduce" })
  app = await openMoney(inside)
  server = moneyServer(app)
})
afterEach(() => {
  closeEntry()
  vi.unstubAllGlobals()
})

describe("an expense", () => {
  it("takes the amount, a category and Save, and is paid with the usual card", async () => {
    await start()
    await type("570")
    await pick("Food")
    await press("Save ₹570")
    await gone()
    expect(message()).toBe("₹570 saved to Food")
    expect(await balance("Everyday card")).toBe(-(1_801_00 + 570_00))
  })

  it("is written with the keys of a computer, without a click", async () => {
    await start()
    await expect.poll(() => document.activeElement === amount.element()).toBe(true)
    await userEvent.keyboard("500+7*10")
    await amountIs("₹570")
    await userEvent.fill(field("Note"), "lunch")
    await expect.element(category("Food")).toBeChecked()
    // Enter in the note is done with the note. The next one saves.
    await userEvent.keyboard("{Enter}")
    expect(document.activeElement).toBe(amount.element())
    expect(saved()).toEqual([])
    await userEvent.keyboard("{Enter}")
    await gone()
    expect(await balance("Everyday card")).toBe(-(1_801_00 + 570_00))
  })

  it("names what is missing until it can be saved", async () => {
    await start()
    await expect.element(button("Enter an amount")).toBeDisabled()
    await expect.element(button("Save and next")).toBeDisabled()
    await type("5")
    await expect.element(button("Pick a category")).toBeDisabled()
    await userEvent.keyboard("{Enter}")
    expect(saved()).toEqual([])
    await pick("Food")
    await expect.element(button("Save ₹5")).toBeEnabled()
    await expect.element(button("Save and next")).toBeEnabled()
  })

  it("says before it is saved what is safe to spend then", async () => {
    await start()
    await type("570")
    await expect.element(effect()).toHaveTextContent("")
    await pick("Food")
    // 31,721 less what the card needs, 2,371, and the cushion.
    await expect.element(effect()).toHaveTextContent("Safe to spend: ₹19,350.")
    await press(/^Paid with/)
    await press(/^Cash/)
    await expect
      .element(effect())
      .toHaveTextContent("Cash shows only ₹500. Safe to spend: ₹19,350.")
  })

  it("says so when safe to spend cannot be worked out", async () => {
    await start()
    server.on(timelineContracts.moneySnapshot, () => refuse("rule", "Not now."))
    await client.invalidateQueries()
    await type("570")
    await pick("Food")
    await expect
      .element(effect())
      .toHaveTextContent("What is safe to spend cannot be worked out now.")
    await expect.element(button("Save ₹570")).toBeEnabled()
  })

  it("can be on another day, paid another way, in a smaller category, with a note", async () => {
    await start()
    await type("80")
    await pick("Food")
    await press("Lunch")
    await userEvent.fill(field("Note"), "With Meena")
    await press(/^Paid with/)
    await press(/^Cash/)
    await expect.element(button("Paid with Cash")).toBeVisible()
    await press(/^When/)
    await press("Thu 24")
    await expect.element(button("When Yesterday")).toBeVisible()
    await press("Save ₹80")
    await gone()
    expect(saved()).toMatchObject([
      {
        kind: "out",
        amount: 80_00,
        accountId: idOf("Cash"),
        categoryId: idOf("Lunch"),
        date: "2026-12-24",
        note: "With Meena",
      },
    ])
    expect(message()).toBe("₹80 saved to Food")
  })

  it("goes back to the whole category when the smaller one is pressed again", async () => {
    await start()
    await pick("Food")
    await press("Lunch")
    await expect.element(button("Lunch")).toHaveAttribute("aria-pressed", "true")
    await expect.element(category("Food")).toBeChecked()
    await press("Lunch")
    await expect.element(button("Lunch")).toHaveAttribute("aria-pressed", "false")
    await expect.element(category("Food")).toBeChecked()
  })
})

it("adds income to the account for it", async () => {
  await start("in")
  await type("5000")
  await expect.element(category("Food")).not.toBeInTheDocument()
  await pick("Salary")
  await expect.element(button("Into Main bank")).toBeVisible()
  await press("Save ₹5,000")
  await gone()
  expect(message()).toBe("₹5,000 added to Main bank")
  expect(await balance("Main bank")).toBe(36_221_00)
})

it("keeps the amount, the note and the day when the kind changes", async () => {
  await start()
  await type("70")
  await userEvent.fill(field("Note"), "Sold a chair")
  await press(/^When/)
  await press("Wed 23")
  await userEvent.click(page.getByRole("radio", { name: "Income" }))
  await amountIs("₹70")
  await expect.element(field("Note")).toHaveValue("Sold a chair")
  await expect.element(button("When Wed, 23 Dec")).toBeVisible()
})

it("opens from the buttons on Money, already set", async () => {
  await start()
  await userEvent.keyboard("{Escape}")
  await gone()
  await press("Income")
  await expect.element(page.getByRole("radio", { name: "Income" })).toBeChecked()
  await userEvent.keyboard("{Escape}")
  await gone()
  expect(document.activeElement).toBe(button("Income").element())
  await press("Expense")
  await expect.element(page.getByRole("radio", { name: "Expense" })).toBeChecked()
})

describe("saving", () => {
  it("stores one entry for two quick taps", async () => {
    await start()
    await type("570")
    await pick("Food")
    const save = button("Save ₹570").element() as HTMLElement
    save.click()
    save.click()
    await gone()
    expect(saved()).toHaveLength(1)
    expect(await balance("Everyday card")).toBe(-(1_801_00 + 570_00))
  })

  it("goes on with the next one, on the same day, paid the same way", async () => {
    await start()
    await type("570")
    await pick("Food")
    await press(/^Paid with/)
    await press(/^Main bank/)
    await press(/^When/)
    await press("Thu 24")
    await press("Save and next")
    await expect.element(effect()).toHaveTextContent("₹570 saved to Food.")
    await amountIs("₹0")
    expect(document.activeElement).toBe(amount.element())
    expect(message()).toBeUndefined()
    await expect.element(button("Paid with Main bank")).toBeVisible()
    await expect.element(button("When Yesterday")).toBeVisible()
    await expect.element(category("Food")).not.toBeChecked()
    await type("30")
    await pick("Travel")
    await press("Save ₹30")
    await gone()
    expect(new Set(saved().map(({ id }) => id)).size).toBe(2)
    expect(await balance("Main bank")).toBe(30_621_00)
  })

  it("keeps everything when the category was hidden on another device meanwhile", async () => {
    await start()
    await type("570")
    await pick("Food")
    await userEvent.fill(field("Note"), "With Meena")
    const food = (await app.lists()).categories.find(({ name }) => name === "Food")
    if (food === undefined) throw new Error("no Food")
    await app.removeCategory({ id: food.id, version: food.version })
    await press("Save ₹570")
    await expect.element(page.getByRole("alert").first()).toBeVisible()
    await amountIs("₹570")
    await expect.element(field("Note")).toHaveValue("With Meena")
    await expect.element(button("Pick a category")).toBeVisible()
    await expect.element(category("Food")).not.toBeInTheDocument()
    expect(message()).toBeUndefined()
    await pick("Groceries")
    await press("Save ₹570")
    await gone()
    expect(await balance("Everyday card")).toBe(-(1_801_00 + 570_00))
  })

  it("keeps everything when the app cannot be reached, and saves it once with another try", async () => {
    await start()
    await type("570")
    await pick("Food")
    // It arrives, but the answer does not.
    server.on(routes.saveEntry, async (input) => {
      await app.saveEntry(input)
      return refuse("unavailable", "The app cannot be reached.")
    })
    await press("Save ₹570")
    await expect
      .element(page.getByRole("alert").first())
      .toHaveTextContent("The app cannot be reached.")
    server = moneyServer(app)
    await press("Save ₹570")
    await gone()
    expect(await balance("Everyday card")).toBe(-(1_801_00 + 570_00))
  })

  it("opens again with the reason when it was closed before the answer came", async () => {
    await start()
    await type("570")
    await pick("Food")
    let answer: (response: Response) => void = () => undefined
    server.on(routes.saveEntry, () => new Promise<Response>((resolve) => (answer = resolve)))
    await press("Save ₹570")
    await userEvent.keyboard("{Escape}")
    await gone()
    answer(refuse("rule", "This account is closed."))
    await expect
      .element(page.getByRole("alert").first())
      .toHaveTextContent("This account is closed.")
    await amountIs("₹570")
  })
})

describe("closing", () => {
  it("asks before it throws away an amount", async () => {
    await start()
    await type("570")
    await userEvent.keyboard("{Escape}")
    const asks = sheet("Throw this entry away?")
    await expect.element(asks).toBeVisible()
    await press("Keep writing")
    await gone("Throw this entry away?")
    await amountIs("₹570")
    await userEvent.keyboard("{Escape}")
    await press("Throw it away")
    await gone()
    expect(saved()).toEqual([])
    openEntry()
    await amountIs("₹0")
  })

  it("asks nothing when nothing was typed", async () => {
    await start()
    await pick("Food")
    await userEvent.keyboard("{Escape}")
    await gone()
    openEntry()
    await expect.element(category("Food")).not.toBeChecked()
  })
})

describe("a lock", () => {
  it("keeps what is half-written, and a sign-out does not", async () => {
    await start()
    await type("570")
    closeApp(client, "locked")
    expect(useEntryScreen.getState()).toMatchObject({ open: true })
    expect(useEntryScreen.getState().draft?.keypad.written).toBe("570")
    closeApp(client, "signed_out")
    expect(useEntryScreen.getState()).toMatchObject({ open: false, draft: null })
  })
})

describe("something new halfway", () => {
  it("chooses the new category, and loses nothing", async () => {
    await start()
    await type("570")
    await userEvent.fill(field("Note"), "For the cat")
    await press("New")
    const made = sheet("New category")
    await userEvent.fill(made.getByRole("textbox", { name: "Name" }), "Pets")
    await userEvent.click(made.getByRole("button", { name: "Add category" }))
    await gone("New category")
    await expect.element(category("Pets")).toBeChecked()
    await amountIs("₹570")
    await expect.element(field("Note")).toHaveValue("For the cat")
    // It would lie over Save.
    expect(message()).toBeUndefined()
    await press("Save ₹570")
    await gone()
    expect(message()).toBe("₹570 saved to Pets")
  })

  it("chooses the new smaller category", async () => {
    await start()
    await type("20")
    await pick("Food")
    await userEvent.click(button("New").nth(1))
    await userEvent.fill(field("Smaller category"), "Tea")
    await userEvent.keyboard("{Enter}")
    await expect.element(button("Tea")).toHaveAttribute("aria-pressed", "true")
    await press("Save ₹20")
    await gone()
    const tea = (await app.lists()).categories.find(({ name }) => name === "Tea")
    expect(saved()).toMatchObject([{ categoryId: tea?.id }])
  })

  it("says why a smaller category cannot be added", async () => {
    await start()
    await pick("Food")
    await userEvent.click(button("New").nth(1))
    await userEvent.fill(field("Smaller category"), "lunch")
    // The + of the keypad has the same name.
    await userEvent.click(button("Add").first())
    await expect
      .element(page.getByRole("alert").first())
      .toHaveTextContent("Two smaller categories have one name.")
    await expect.element(field("Smaller category")).toHaveValue("lunch")
  })

  it("chooses the new account, but not one that nothing can be paid with", async () => {
    await start()
    await type("20")
    await pick("Food")
    const add = async (kind: string, name: string) => {
      await press(/^Paid with/)
      await press("New account or card")
      const made = sheet("New account or card")
      await userEvent.click(made.getByRole("radio", { name: kind, exact: true }))
      await userEvent.fill(made.getByRole("textbox", { name: "Name" }), name)
      return made
    }
    const wallet = await add("Wallet", "Travel wallet")
    await userEvent.fill(wallet.getByRole("textbox", { name: "In it now" }), "300")
    await userEvent.click(wallet.getByRole("button", { name: "Add wallet" }))
    await gone("New account or card")
    await expect.element(button("Paid with Travel wallet")).toBeVisible()
    await amountIs("₹20")
    // Nothing is known of it yet that a figure could rest on, until it is stored.
    await expect.element(effect()).toHaveTextContent("Safe to spend: ₹20,200.")
  })
})
