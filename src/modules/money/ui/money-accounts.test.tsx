import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { useEntryScreen } from "@/client/stores/entry"
import { setPreferences } from "@/components/preferences/preferences"
import type { DateKey } from "@/shared/date"
import {
  accountRow,
  billRow,
  cardRow,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  personRow,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { WithAddress } from "../../../../tests/helpers/address"
import {
  behind,
  button,
  open,
  press,
  putBehind,
  screenForEach,
  sheet,
} from "../../../../tests/helpers/entry-screen"
import { refuse } from "../../../../tests/helpers/fake-server"
import { timelineContracts } from "@/modules/timeline/domain"
import { moneyContracts } from "../domain"
import { AccountsScreen } from "."
// Fetched before the first test, so that no test waits for it to be built.
import "./accounts-below"

/*
 * Christmas Day 2026. ₹31,221 in the bank, ₹500 in cash and ₹44,500 set aside make ₹76,221. The card
 * owes ₹1,801 of its ₹1,00,000, a loan ₹2,10,000, and Ravi owes ₹800.
 */
const start: DateKey = "2026-10-01"
const accounts = [
  cardRow("Everyday card", { limit: 1_00_000_00, statementDay: 26, dueDay: 15 }),
  accountRow("Main bank", { position: 1, colour: "blue" }),
  accountRow("Cash", { position: 2, typeId: typeOf("Cash").id, counts: false }),
  accountRow("Savings", { position: 3, typeId: typeOf("Savings").id }),
  accountRow("Bike loan", { position: 4, typeId: typeOf("Loan").id }),
  personRow("Ravi"),
]
const balanceChecks = [
  // From after its last bill, as the app takes older ones as paid.
  checkRow("Everyday card", -1_801_00),
  checkRow("Main bank", 31_421_00, { date: start }),
  checkRow("Cash", 500_00, { date: start }),
  checkRow("Savings", 44_500_00, { date: "2026-11-12" }),
  checkRow("Bike loan", -2_10_000_00, { date: "2026-12-20" }),
  checkRow("Ravi", 800_00, { date: start }),
]
const behindIt = {
  ...{ accounts, balanceChecks },
  items: [
    itemRow("Bike payment", {
      ...{ entryKind: "move", label: "loan", toAccountId: idOf("Bike loan"), amount: 14_200_00 },
      ...{ startsOn: "2027-01-05", rateBps: 1_400 },
    }),
  ],
  transactions: [entryRow("Lunch", { note: "Lunch" })],
  settings: [
    settingsRow({
      ...{ trackingSince: start, payAccountId: idOf("Main bank") },
      incomeAccountId: idOf("Main bank"),
    }),
  ],
}

screenForEach(behindIt)
const { pathname } = window.location
const cleanAddress = () => {
  window.history.replaceState(null, "", pathname)
}
beforeEach(cleanAddress)
afterEach(cleanAddress)

const part = (name: string) => page.getByRole("region", { name, exact: true })
const stack = page.getByRole("group", { name: "Accounts you spend from" })
const words = (where: { query: () => Element | null }) =>
  (where.query()?.textContent ?? "").replaceAll(/\s+/g, " ")
const says = (text: string | RegExp) =>
  expect.poll(() => words({ query: () => document.body })).toMatch(text)
const partSays = (name: string, text: string | RegExp) =>
  expect.poll(() => words(part(name))).toMatch(text)
const noPart = (name: string) => expect.element(part(name)).not.toBeInTheDocument()
const draw = () => {
  open(
    <WithAddress>
      <AccountsScreen />
    </WithAddress>,
  )
}
const show = async () => {
  draw()
  await expect.element(stack).toBeVisible()
}

describe("all accounts", () => {
  it("says what there is and what is owed on cards", async () => {
    await show()
    await says("What you have₹76,221₹76,221₹1,801 owed on Everyday card")
    expect(stack.getByRole("button").elements()).toHaveLength(3)
  })

  it("keeps money set aside and loans in a list below", async () => {
    await show()
    await partSays("Savings and loans", /Savings ?Never counted as safe to spend₹44,500/)
    await partSays("Savings and loans", /Bike loan ?₹14,200 a month at 14%₹2,10,[\d,]+ owed/)
    await press("Add account")
    await expect.element(sheet("New account or card")).toBeVisible()
  })

  it("does not show a closed one", async () => {
    await putBehind({
      ...behindIt,
      accounts: [
        ...accounts,
        accountRow("Old wallet", { position: 9, typeId: typeOf("Wallet").id, closedAt: 1 }),
      ],
      balanceChecks: [...balanceChecks, checkRow("Old wallet", 0)],
    })
    await show()
    // The line over time may still name it, as it can have had something in those months.
    expect(words(stack) + words(part("Savings and loans"))).not.toContain("Old wallet")
  })
})

describe("the account in front", () => {
  it("is the first of the owner, with its bill, days, payer and limit", async () => {
    await show()
    await expect.poll(() => words(stack)).toContain("Closes 26 Dec, leaves your bank 15 Jan")
    await partSays("This card bill", "1% of your ₹1,00,000 limit")
    await partSays("This card bill", "This bill closes26 DecBill so far₹1,801")
    await partSays("This card bill", "Leaves Main bank15 Jan")
    await press("Pay bill")
    expect(useEntryScreen.getState().draft).toMatchObject({
      ...{ mode: "move", accountId: idOf("Main bank"), toAccountId: idOf("Everyday card") },
      paysOff: { cardId: idOf("Everyday card"), statementDate: null },
    })
  })

  it("changes with a tap, and stays in the address", async () => {
    await show()
    await userEvent.click(stack.getByText("Main bank"))
    await expect.poll(() => words(stack)).toContain("Counted in safe to spend")
    expect(window.location.search).toBe(`?show=${idOf("Main bank")}`)
    await noPart("This card bill")
    await partSays("Latest here", /AllLunch ?21 Dec₹200/)
    await press("Transfer")
    expect(useEntryScreen.getState().draft).toMatchObject({
      ...{ mode: "move", accountId: idOf("Main bank"), toAccountId: null },
    })
  })

  it("comes from the address, and says when it is left out of safe to spend", async () => {
    window.history.replaceState(null, "", `?show=${idOf("Cash")}`)
    await show()
    await expect.poll(() => words(stack)).toContain("Not counted in safe to spend")
    await partSays("Latest here", "No entries yet.")
    await press("Edit")
    await expect.element(sheet("Edit account")).toBeVisible()
  })

  it("is the first one when the address names none of them", async () => {
    window.history.replaceState(null, "", "?show=nobody")
    await show()
    await expect
      .element(stack.getByRole("button", { name: /^Everyday card/ }))
      .toHaveAttribute("aria-pressed", "true")
  })

  it("shows a bill that is out before the one that grows", async () => {
    await putBehind({
      ...behindIt,
      accounts: [cardRow("Everyday card"), ...accounts.slice(1)],
      cardStatements: [billRow("Everyday card", { amount: 1_801_00 })],
    })
    await show()
    await expect.poll(() => words(stack)).toContain("₹1,801 to pay by 8 Jan")
    await partSays("This card bill", /Bill of 20 Dec₹1,801Leaves Main bank8 Jan/)
    await press("Pay bill")
    expect(useEntryScreen.getState().draft?.paysOff).toMatchObject({ statementDate: "2026-12-20" })
  })

  it("has an overdue bill leave the account that it was made for", async () => {
    await putBehind({
      ...behindIt,
      accounts: [cardRow("Everyday card"), ...accounts.slice(1)],
      cardStatements: [
        billRow("Everyday card", {
          ...{ dueDate: "2026-12-23", amount: 1_801_00, reopened: true },
          ...{ paidFromId: idOf("Cash"), endsOn: "2027-01-20" },
        }),
      ],
    })
    await show()
    await partSays("This card bill", /Bill of 20 Dec₹1,801Leaves Cash/)
    await partSays("This card bill", /Bill so far₹0Leaves Main bank/)
    await press("Pay bill")
    expect(useEntryScreen.getState().draft).toMatchObject({ accountId: idOf("Cash") })
  })

  it("has nothing to pay when nothing is owed", async () => {
    await putBehind({
      ...behindIt,
      balanceChecks: [checkRow("Everyday card", 0, { date: start }), ...balanceChecks.slice(1)],
    })
    await show()
    await says("nothing owed on your card")
    await expect.element(button("Edit")).toBeVisible()
    await expect.element(button("Pay bill")).not.toBeInTheDocument()
  })
})

describe("cash below zero", () => {
  const short = {
    ...behindIt,
    balanceChecks: balanceChecks.map((check) =>
      check.accountId === idOf("Cash") ? { ...check, amount: -480_00 } : check,
    ),
  }

  it("has a minus and is not owed, covered and in front", async () => {
    await putBehind(short)
    await show()
    const cash = () => words(stack.getByRole("button", { name: /^Cash/ }))
    await expect.poll(cash).toContain("−₹480")
    expect(cash()).not.toContain("owed")
    await userEvent.click(stack.getByText("Cash"))
    await expect.poll(cash).toContain("Not counted in safe to spend")
    expect(cash()).toContain("−₹480")
    expect(cash()).not.toContain("owed")
  })

  it("asks for the withdrawal that is missing, and fills it in", async () => {
    await putBehind(short)
    await show()
    await press(/^Did you take cash out\?/)
    expect(useEntryScreen.getState().draft).toMatchObject({
      ...{ mode: "move", accountId: idOf("Main bank"), toAccountId: idOf("Cash") },
      ...{ keypad: { written: "480" }, filled: true },
    })
  })

  it("asks nothing while there is enough", async () => {
    await show()
    await partSays("Over time", "In your accounts")
    expect(document.body.textContent).not.toContain("Did you take cash out?")
  })

  it("says only that it is short while amounts are hidden", async () => {
    setPreferences({ hidden: true })
    await putBehind(short)
    await show()
    await says("Did you take cash out?")
    expect(document.body.textContent).not.toMatch(/₹ ?\d|−/)
  })
})

describe("over time", () => {
  const choice = (name: string) => page.getByRole("radio", { name, exact: true })
  const now = () =>
    page.getByRole("row", { name: /^Now/, includeHidden: true }).query()?.lastElementChild
      ?.textContent

  it("adds up to the difference, people too", async () => {
    await show()
    await partSays(
      "Over time",
      /In your accounts₹76,221Owed to you₹800Credit cards−₹1,801Loans−₹2,10,[\d,]+Difference−₹1,3\d,\d{3}/,
    )
    await expect.poll(now).toBe("₹76,221")
    await userEvent.click(choice("Owe"))
    await expect.poll(now).toMatch(/^₹2,1\d,\d{3}/)
    await userEvent.click(choice("Difference"))
    await expect.poll(now).toMatch(/^−₹1,3\d,\d{3}/)
  })

  it("says what changed, and that an account was added on the way", async () => {
    await show()
    await partSays("Over time", "₹44,300 more than at the end of October.")
    await partSays("Over time", "Savings was added on the way, and counts from then on.")
    await userEvent.click(choice("Owe"))
    await partSays(
      "Over time",
      "Everyday card and Bike loan were added on the way, and count from then on.",
    )
  })

  it("draws no zero for the months before anything was known", async () => {
    await show()
    const names = () =>
      page
        .getByRole("row", { includeHidden: true })
        .elements()
        .map((row) => row.textContent)
    await expect.poll(names).toContain("End of JuneNot known")
    expect(names()).toContain("End of October₹31,921")
  })
})

describe("what is not known", () => {
  it("has no figure while the lists are on their way", async () => {
    behind.server.on(moneyContracts.lists, () => new Promise(() => undefined))
    draw()
    await says("Working it out")
    expect(document.body.textContent).not.toContain("₹")
  })

  it("says why there is none, and asks again", async () => {
    behind.server.on(moneyContracts.lists, () => refuse("busy", "The app is busy."))
    draw()
    await says("Not known yet")
    await says("The app is busy.")
    expect(document.body.textContent).not.toContain("₹")
    behind.server.on(moneyContracts.lists, behind.app.lists)
    await press("Try again")
    await says("₹76,221")
  })

  it("shows the accounts also when nothing is known of the bills or the past", async () => {
    behind.server.on(timelineContracts.home, () => refuse("busy", "The app is busy."))
    behind.server.on(moneyContracts.history, () => refuse("busy", "The past is busy."))
    await show()
    await says("What you have₹76,221")
    await partSays("This card bill", "The app is busy.")
    // Without the bill it would pay all that is owed.
    await expect.element(button("Pay bill")).toBeDisabled()
    await partSays("Over time", "The past is busy.")
  })
})

it("gives no amount away while amounts are hidden", async () => {
  setPreferences({ hidden: true })
  await show()
  await partSays("Over time", "Difference")
  await partSays("Savings and loans", "Bike loan")
  expect(document.body.textContent).not.toMatch(/₹ ?\d/)
})

it("does not tell a card with money on it from one that owes, while amounts are hidden", async () => {
  await putBehind({
    ...behindIt,
    balanceChecks: [checkRow("Everyday card", 250_00), ...balanceChecks.slice(1)],
  })
  await show()
  await expect.poll(() => words(stack)).toContain("In credit")
  await says("nothing owed on your card")
  setPreferences({ hidden: true })
  await says("₹•••• owed on your card")
  await expect.poll(() => words(stack)).toContain("Closes 26 Dec, leaves your bank 15 Jan")
  expect(words({ query: () => document.body })).not.toMatch(/in credit|\d% of/i)
})
