import { QueryClientProvider } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { page, userEvent } from "vitest/browser"
import { makeQueryClient } from "@/client/query-client"
import { useNotice } from "@/client/stores/notice"
import { setPreferences } from "@/components/preferences/preferences"
import {
  accountRow,
  cardRow,
  checkRow,
  idOf,
  itemRow,
  startTypes,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { refuse } from "../../../../tests/helpers/fake-server"
import { moneyServer } from "../../../../tests/helpers/money-server"
import { device, show } from "../../../../tests/helpers/show"
import { type MoneyApp, openMoney } from "../../../../tests/memory/money-app"
import { moneyContracts as routes } from "../domain"
import { AccountList, TypeList } from "."

/* The screens with the real use cases behind them, on tables in memory. */

const inside = {
  accountTypes: startTypes,
  accounts: [
    accountRow("Main bank", { colour: "blue" }),
    accountRow("Second bank", { position: 1, counts: false }),
    cardRow("Everyday card", { position: 2, limit: 1_00_000_00 }),
    accountRow("Old wallet", { position: 3, typeId: typeOf("Wallet").id, closedAt: 1 }),
  ],
  balanceChecks: [
    checkRow("Main bank", 31_221_00),
    checkRow("Second bank", 0),
    checkRow("Everyday card", -1_801_00),
    checkRow("Old wallet", 0),
  ],
  settings: [settingsRow({ payAccountId: idOf("Main bank"), incomeAccountId: idOf("Main bank") })],
}

let app: MoneyApp
let server: ReturnType<typeof moneyServer>

const start = async (what = <AccountList />) => {
  server = moneyServer(app)
  show(<QueryClientProvider client={makeQueryClient()}>{what}</QueryClientProvider>)
  await expect.element(page.getByRole("list").first()).toBeVisible()
}
const button = (name: string | RegExp) =>
  page.getByRole("button", typeof name === "string" ? { name, exact: true } : { name })
const field = (name: string) => page.getByRole("textbox", { name, exact: true })
const choice = (name: string | RegExp) => page.getByRole("radio", { name })
const press = (name: string | RegExp) => userEvent.click(button(name))
const sheet = (name: string) => page.getByRole("dialog", { name })
const notice = () => {
  const { notice: now } = useNotice.getState()
  return now?.message
}
const rows = () =>
  page
    .getByRole("listitem")
    .elements()
    .map((row) => row.textContent.replace(/\s+/g, " ").trim())

beforeEach(async () => {
  useNotice.setState({ notice: null })
  setPreferences({ hidden: false })
  // A sheet is then where it belongs at once.
  await device({ "prefers-reduced-motion": "reduce" })
  app = await openMoney(inside)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe("the list of accounts", () => {
  it("shows what is in each, and what is owed without a minus", async () => {
    await start()
    expect(rows()).toEqual([
      "Main bank Bank account₹31,221",
      "Second bank Bank account, not counted₹0",
      "Everyday card Credit card₹1,801 owed",
      "Old wallet Closed",
    ])
  })

  it("stays on the narrowest screen with large text, in letters that are wide", async () => {
    app = await openMoney({
      ...inside,
      balanceChecks: inside.balanceChecks.map((check) => ({ ...check, amount: -2_10_000_00 })),
    })
    await start()
    await page.viewport(320, 700)
    // As wide as the letters of a system that has other ones.
    document.documentElement.style.cssText = "font-size: 200%; letter-spacing: 0.08em"
    const ends = button(/(owed|−₹2,10,000)$/)
      .elements()
      .map((row) => row.lastElementChild?.getBoundingClientRect().right ?? Infinity)
    document.documentElement.style.cssText = ""
    await page.viewport(390, 844)
    expect(ends).toHaveLength(3)
    expect(Math.max(...ends)).toBeLessThanOrEqual(320)
  })

  it("hides the amounts here too, and does not say which way they go", async () => {
    setPreferences({ hidden: true })
    await start()
    const shown = rows().join()
    expect(shown).not.toMatch(/\d/)
    expect(shown).toContain("Everyday card Credit card₹••••hidden owed")
  })

  it("stores a new order once", async () => {
    await start()
    await press("Reorder")
    await press("Move Everyday card up")
    await press("Move Everyday card up")
    await press("Done")
    await expect.poll(notice).toBe("New order saved")
    expect(server.asked(routes.reorder)).toHaveLength(1)
    const { accounts } = await app.lists()
    expect(accounts[0]?.name).toBe("Everyday card")
  })

  it("says why it could not be read, and tries again", async () => {
    server = moneyServer(app)
    server.on(routes.lists, () => refuse("rule", "Something went wrong here."))
    show(
      <QueryClientProvider client={makeQueryClient()}>
        <AccountList />
      </QueryClientProvider>,
    )
    await expect.element(page.getByRole("alert")).toHaveTextContent("Something went wrong here.")
    server.on(routes.lists, app.lists)
    await press("Try again")
    await expect.element(button(/^Main bank/)).toBeVisible()
  })
})

describe("a new account", () => {
  beforeEach(async () => {
    await start()
    await press("New account")
    await expect.element(sheet("New account or card")).toBeVisible()
  })

  it("keeps what was typed when the type changes, and asks what that type needs", async () => {
    await userEvent.fill(field("Name"), "Shopping card")
    await userEvent.fill(field("In it now"), "5,000")
    await userEvent.click(choice("Teal"))
    await expect.element(page.getByRole("switch")).toBeChecked()

    await userEvent.click(choice("Loan"))
    await userEvent.fill(field("Each month"), "2000")
    await userEvent.click(choice("Credit card"))
    await expect.element(field("Name")).toHaveValue("Shopping card")
    await expect.element(field("Owed now")).toHaveValue("5,000")
    await expect.element(choice("Teal")).toBeChecked()
    expect(field("Each month").elements()).toHaveLength(0)
    expect(page.getByRole("switch").elements()).toHaveLength(0)

    await userEvent.fill(field("Bill closes on day"), "20")
    await userEvent.fill(field("Paid on day"), "8")
    await userEvent.fill(field("On the bill that is out"), "3000")
    await press("Add credit card")
    await expect.poll(notice).toBe("Shopping card added")
    expect(await app.account("Shopping card")).toMatchObject({
      balance: -5_000_00,
      colour: "teal",
      card: { statementDay: 20, dueDay: 8, paidFromId: idOf("Main bank") },
      limit: null,
    })
    expect(await app.rows("cardStatements")).toMatchObject([{ amount: 3_000_00 }])
  })

  it("says what is wrong beside each field, and goes to the first one", async () => {
    await userEvent.click(choice("Credit card"))
    await userEvent.fill(field("Name"), "everyday CARD ")
    await userEvent.fill(field("Paid on day"), "31")
    await userEvent.fill(field("Limit"), "1,5")
    await press("Add credit card")
    for (const why of [
      "You already have an account with that name.",
      "Enter an amount, or 0.",
      "Enter the limit, or leave it empty.",
    ]) {
      await expect.element(page.getByText(why)).toBeVisible()
    }
    expect(page.getByText(/^Use days from 1 to 28/).elements()).toHaveLength(2)
    expect(document.activeElement).toBe(field("Name").element())
    expect(server.asked(routes.saveAccount)).toEqual([])

    await userEvent.fill(field("Name"), "Other card")
    expect(page.getByText(/^You already have/).elements()).toHaveLength(0)
  })

  it("asks for the type again when it works in another way by now", async () => {
    await userEvent.click(choice("Loan"))
    await userEvent.fill(field("Name"), "Bike loan")
    await userEvent.fill(field("Owed now"), "5,000")
    // On another device. This one reads the lists when somebody comes back to it.
    await app.saveType({ ...typeOf("Loan"), behaviour: "spend" })
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }))
    const why = page.getByText("This type works in another way now. Choose it again.")
    await expect.element(why).toBeVisible()
    await expect.element(choice("Loan")).not.toBeChecked()
    await press("Add loan")
    expect(server.asked(routes.saveAccount)).toEqual([])

    await userEvent.click(choice("Loan"))
    await expect.element(field("In it now")).toHaveValue("5,000")
    expect(why.elements()).toHaveLength(0)
  })

  it("adds a loan with its payment", async () => {
    await userEvent.click(choice("Loan"))
    await userEvent.fill(field("Name"), "Bike loan")
    await userEvent.fill(field("Owed now"), "50000")
    await userEvent.fill(field("Each month"), "2,500.50")
    await userEvent.fill(field("Interest, % a year"), "10.5")
    await userEvent.fill(field("Paid on day"), "5")
    await userEvent.click(choice("Second bank"))
    await press("Add loan")
    await expect.poll(notice).toBe("Bike loan added")
    expect(await app.account("Bike loan")).toMatchObject({
      loan: { rateBps: 1050, paymentDay: 5 },
      payment: { amount: 2_500_50, paidFromId: idOf("Second bank") },
    })
  })

  it("offers to bring back a closed one of the same name", async () => {
    await userEvent.fill(field("Name"), "old wallet")
    await expect.element(page.getByText("You closed Old wallet.")).toBeVisible()
    await press("Show it again")
    await expect.poll(notice).toBe("Account shown again")
    expect(await app.account("Old wallet")).toMatchObject({ closed: false })
  })

  it("can have a type of your own, made on the way", async () => {
    await userEvent.fill(field("Name"), "Lunch card")
    await userEvent.fill(field("In it now"), "2000")
    await press("New type")
    const type = sheet("New account type")
    await expect.element(type).toBeVisible()
    await userEvent.fill(type.getByRole("textbox", { name: "Name" }), "Meal card")
    await userEvent.click(type.getByRole("radio", { name: "Food" }))
    await userEvent.click(type.getByRole("button", { name: "Add type" }))

    await expect.element(choice("Meal card")).toBeChecked()
    await expect.element(field("Name")).toHaveValue("Lunch card")
    await press("Add meal card")
    await expect.poll(notice).toBe("Lunch card added")
    const { types } = await app.lists()
    const { typeId } = await app.account("Lunch card")
    expect(types.find(({ id }) => id === typeId)).toMatchObject({ name: "Meal card", icon: "food" })
  })
})

describe("an account that is there", () => {
  it("opens with what it has, and offers only types it can have", async () => {
    await start()
    await press(/^Everyday card/)
    await expect.element(sheet("Edit account")).toBeVisible()
    await expect.element(field("Name")).toHaveValue("Everyday card")
    await expect.element(field("Bill closes on day")).toHaveValue("20")
    await expect.element(field("Limit")).toHaveValue("1,00,000")
    await expect.element(choice("Main bank")).toBeChecked()
    await expect.element(choice("Credit card")).toBeChecked()
    expect(choice("Bank account").elements()).toHaveLength(0)
    expect(field("Owed now").elements()).toHaveLength(0)

    await userEvent.fill(field("Name"), "Travel card")
    await userEvent.fill(field("Limit"), "")
    await press("Save changes")
    await expect.element(button(/^Travel card/)).toBeVisible()
    await expect.poll(notice).toBe("Account saved")
    expect(await app.account("Travel card")).toMatchObject({ limit: null, version: 2 })
  })

  it("does not show a hidden limit, and keeps it when nothing is typed", async () => {
    const past = itemRow("Fuel", { accountId: idOf("Everyday card"), status: "ended" })
    app = await openMoney({ ...inside, items: [past] })
    setPreferences({ hidden: true })
    await start()
    await press(/^Everyday card/)
    await expect.element(field("Limit")).toHaveValue("")
    expect(field("Limit").element().getAttribute("placeholder")).toBe("₹•••• is hidden")
    await press("Close this account")
    await expect.element(page.getByText(/^It still shows ₹•••• owed\./)).toBeVisible()
    await press("Save changes")
    await expect.poll(notice).toBe("Account saved")
    expect(await app.account("Everyday card")).toMatchObject({ limit: 1_00_000_00 })
  })

  it("says that past charts change when it moves to money set aside", async () => {
    await start()
    await press(/^Second bank/)
    const said = page.getByText("Past charts will be worked out again.")
    expect(said.elements()).toHaveLength(0)
    await userEvent.click(choice("Savings"))
    await expect.element(said).toBeVisible()
  })

  it("says what is in the way of closing it, and leads there", async () => {
    app = await openMoney({ ...inside, items: [itemRow("House rent")] })
    await start()
    await press(/^Main bank/)
    await press("Close this account")
    await expect.element(page.getByText(/^It still shows ₹31,221\./)).toBeVisible()
    await expect.element(page.getByText(/^House rent still uses it\./)).toBeVisible()
    await expect.element(page.getByText(/^It pays Everyday card\./)).toBeVisible()
    expect(server.asked(routes.closeAccount)).toEqual([])

    await press("Open Everyday card")
    await expect.element(field("Name")).toHaveValue("Everyday card")
    await userEvent.click(choice("Second bank"))
    await press("Save changes")
    await expect.poll(notice).toBe("Account saved")
    expect(await app.account("Everyday card")).toMatchObject({
      card: { paidFromId: idOf("Second bank") },
    })
  })

  it("lets another one take over when it is the usual one", async () => {
    app = await openMoney({
      ...inside,
      accounts: inside.accounts.filter(({ name }) => name.endsWith("bank")),
      balanceChecks: [checkRow("Main bank", 0), checkRow("Second bank", 0)],
    })
    await start()
    await press(/^Main bank/)
    await press("Delete this account")
    await expect.element(page.getByText(/^You usually pay with it\./)).toBeVisible()
    await userEvent.click(choice("Second bank"))
    await press("Delete this account")
    await expect.poll(notice).toBe("Main bank deleted")
    expect(await app.lists()).toMatchObject({
      payAccountId: idOf("Second bank"),
      incomeAccountId: idOf("Second bank"),
      accounts: [{ name: "Second bank" }],
    })
  })

  it("asks for another one first when it is the only one to spend from", async () => {
    app = await openMoney({
      ...inside,
      accounts: [accountRow("Main bank")],
      balanceChecks: [checkRow("Main bank", 0)],
    })
    await start()
    await press(/^Main bank/)
    await press("Delete this account")
    await expect
      .element(page.getByText(/^It is the only account you can spend from\./))
      .toBeVisible()
    await press("Add another account")
    await expect.element(sheet("New account or card")).toBeVisible()
  })

  it("comes back when it was closed", async () => {
    await start()
    await press(/^Old wallet/)
    await press("Show it again")
    await expect.poll(notice).toBe("Account shown again")
    await expect.element(button(/^Old wallet\s*Wallet/)).toBeVisible()
  })

  it("keeps what was typed when the list cannot be read again", async () => {
    await start()
    await press("New account")
    await userEvent.fill(field("Name"), "Joint account")
    server.on(routes.lists, () => refuse("rule", "The app cannot be reached."))
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }))
    await expect
      .poll(() =>
        page
          .getByRole("alert", { includeHidden: true })
          .elements()
          .some((one) => one.textContent.includes("cannot be reached")),
      )
      .toBe(true)
    await expect.element(field("Name")).toHaveValue("Joint account")
  })
})

describe("the types", () => {
  it("stand under what they do for safe to spend", async () => {
    await start(<TypeList />)
    const titles = page
      .getByRole("heading")
      .elements()
      .map((title) => title.textContent)
    expect(titles).toEqual([
      "Money I can spend",
      "Money set aside",
      "Owed, cleared every month",
      "Owed, paid over time",
    ])
    expect(rows()).toEqual([
      "Bank account 2 accounts",
      "Cash Not used",
      "Wallet Only closed accounts",
      "Savings Not used",
      "Investment Not used",
      "Credit card 1 account",
      "Loan Not used",
    ])
  })

  it("keep their behaviour while accounts use them", async () => {
    await start(<TypeList />)
    await press(/^Bank account/)
    await expect
      .element(page.getByText("Money I can spend. This cannot change while accounts use it."))
      .toBeVisible()
    expect(page.getByRole("radiogroup", { name: "How it behaves" }).elements()).toHaveLength(0)
    expect(button("Delete this type").elements()).toHaveLength(0)
    await userEvent.fill(field("Name"), "wallet")
    await press("Save changes")
    await expect.element(page.getByText("You already have a type with that name.")).toBeVisible()
    await userEvent.fill(field("Name"), "Bank")
    await press("Save changes")
    await expect.poll(notice).toBe("Type saved")
    await expect.element(button(/^Bank\s*2 accounts/)).toBeVisible()
  })

  it("show what a behaviour leads to in the choice itself", async () => {
    await start(<TypeList />)
    await press("New type")
    await userEvent.fill(field("Name"), "Fixed deposit")
    await userEvent.click(choice("Money set aside Yours, but never counted as safe to spend"))
    await press("Add type")
    await expect.poll(notice).toBe("Fixed deposit added")

    await press(/^Fixed deposit/)
    await press("Delete this type")
    await expect.poll(notice).toBe("Type deleted")
    expect((await app.lists()).types).toHaveLength(7)
  })
})
