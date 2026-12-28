import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { setPreferences } from "@/components/preferences/preferences"
import type { DateKey } from "@/shared/date"
import {
  accountRow,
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
  amount,
  behind,
  button,
  open,
  press,
  putBehind,
  screenForEach,
  sheet,
} from "../../../../tests/helpers/entry-screen"
import { refuse } from "../../../../tests/helpers/fake-server"
import { moneyContracts } from "../domain"
import { AccountScreen } from "."
// Fetched before the first test, so that no test waits for it to be built.
import "./one-account"

/* Christmas Day 2026. The bank was checked on 1 July and once more on 10 November. */
const start: DateKey = "2026-06-01"
const accounts = [
  cardRow("Everyday card", { limit: 1_00_000_00, statementDay: 26, dueDay: 15 }),
  accountRow("Main bank", { position: 1, colour: "blue" }),
  accountRow("Savings", { position: 3, typeId: typeOf("Savings").id }),
  accountRow("Bike loan", { position: 4, typeId: typeOf("Loan").id }),
  accountRow("Old wallet", { position: 5, typeId: typeOf("Wallet").id, closedAt: 1 }),
  personRow("Ravi"),
]
const balanceChecks = [
  checkRow("Everyday card", -1_801_00),
  checkRow("Main bank", 40_000_00, { date: start }),
  checkRow("Savings", 44_500_00, { date: "2026-11-12" }),
  checkRow("Bike loan", -2_10_000_00, { date: "2026-12-20" }),
  checkRow("Old wallet", 0, { date: start }),
  checkRow("Ravi", 0, { date: start }),
]
const behindIt = {
  ...{ accounts, balanceChecks },
  items: [
    itemRow("Bike payment", {
      ...{ entryKind: "move", label: "loan", toAccountId: idOf("Bike loan"), amount: 14_200_00 },
      ...{ startsOn: "2027-01-05", rateBps: 1_400 },
    }),
  ],
  transactions: [
    entryRow("Lunch", { note: "Lunch", amount: 240_00, date: "2026-12-25" }),
    entryRow("Books", { note: "Books", amount: 760_00, date: "2026-12-19" }),
    ...Array.from({ length: 5 }, (_, at) =>
      entryRow(`Bus ${String(at)}`, { note: "Bus", amount: 100_00, date: "2026-10-04" }),
    ),
  ],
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
const words = (element: Element | null) => (element?.textContent ?? "").replaceAll(/\s+/g, " ")
const says = (text: string | RegExp) => expect.poll(() => words(document.body)).toMatch(text)
const partSays = (name: string, text: string | RegExp) =>
  expect.poll(() => words(part(name).query())).toMatch(text)
const rows = (name: string) => part(name).getByRole("listitem").elements().map(words)
const draw = (name: string) => {
  window.history.replaceState(null, "", `${pathname}?id=${idOf(name)}`)
  open(
    <WithAddress>
      <AccountScreen />
    </WithAddress>,
  )
}
const show = async (name: string) => {
  draw(name)
  await expect.element(page.getByRole("heading", { name, level: 1 })).toBeVisible()
  await expect.element(part("Six months")).toBeVisible()
}

describe("one account", () => {
  it("says what is in it and what that means, and names the page after it", async () => {
    await show("Main bank")
    await says(/Main bank₹38,500₹?[\d,]*Counted in safe to spend\./)
    expect(document.title).toBe("Main bank · Personal tracker")
    await expect.element(page.getByRole("link", { name: "Back" })).toBeVisible()
  })

  it("has six months with the end of each, and the change since then", async () => {
    await show("Main bank")
    await partSays("Six months", "₹1,500 less than six months ago.")
    const table = page.getByRole("table").getByRole("row").elements().map(words)
    expect(table).toEqual([
      "WhenAmount",
      ...["30 Jun₹40,000", "End of July₹40,000", "End of August₹40,000"],
      ...["End of September₹40,000", "End of October₹39,500", "End of November₹39,500"],
      "Now₹38,500",
    ])
    const labels = [...document.querySelectorAll("svg text")].map((one) => one.textContent)
    expect(labels).toEqual(["Jul", "Aug", "Sep", "Oct", "Nov", "Dec"])
  })

  it("begins where it was first checked, and says so", async () => {
    await show("Savings")
    await partSays("Six months", "The same as on 12 Nov.")
    await partSays("Six months", "End of OctoberNot knownEnd of November₹44,500")
  })

  it("counts its entries, shows six and then the rest", async () => {
    await show("Main bank")
    await expect.poll(() => rows("Entries")).toHaveLength(6)
    expect(rows("Entries")[0]).toMatch(/^Lunch ?Today₹240$/)
    expect(rows("Entries")[1]).toMatch(/^Books ?19 Dec₹760$/)
    await partSays("Entries", /^Entries7/)
    await press("Show all 7")
    expect(rows("Entries")).toHaveLength(7)
  })

  it("reads older entries further down in place", async () => {
    const many = Array.from({ length: 45 }, (_, at) =>
      entryRow(`Tea ${String(at)}`, { note: "Tea", amount: 10_00, date: "2026-10-05" }),
    )
    await putBehind({ ...behindIt, transactions: many })
    await show("Main bank")
    await press("Show all 45")
    expect(rows("Entries")).toHaveLength(40)
    await press("Show older entries")
    await expect.poll(() => rows("Entries")).toHaveLength(45)
    await expect.element(button("Show fewer")).toBeVisible()
  })

  it("opens an entry to change it, and follows that everywhere on the page", async () => {
    await show("Main bank")
    await userEvent.click(part("Entries").getByRole("button", { name: /^Lunch/ }))
    await expect.element(amount).toBeVisible()
    await press("Delete")
    await says("₹38,740")
    await partSays("Six months", "₹1,260 less than six months ago.")
    await partSays("Entries", /^Entries6/)
  })

  it("of a card has what is owed, its bill, and pays it", async () => {
    await show("Everyday card")
    await says(/₹1,801₹?[\d,]*Owed now\. Closes 26 Dec, leaves your bank 15 Jan\./)
    await partSays("This card bill", "1% of your ₹1,00,000 limit")
    await press("Pay bill")
    await expect.element(sheet("Add")).toBeVisible()
  })

  it("of a loan offers its payment, from where it is paid", async () => {
    await show("Bike loan")
    await says(/Owed now\. ₹14,200 a month at 14%\./)
    await expect.element(part("This card bill")).not.toBeInTheDocument()
    await press("Pay")
    await expect.element(sheet("Add")).toBeVisible()
    await expect.poll(() => amount.query()?.textContent).toBe("₹14,200")
    await press(/^Save ₹/)
    await expect.element(sheet("Add")).not.toBeInTheDocument()
    await partSays("Entries", /Bike loan payment/)
  })

  it("shows a closed one with its past, and only its form", async () => {
    await show("Old wallet")
    await says("Closed.")
    await expect.element(button("Adjust")).not.toBeInTheDocument()
    await expect.element(button("Transfer")).not.toBeInTheDocument()
    await press("Edit")
    await expect.element(button("Show it again")).toBeVisible()
  })

  it.each([
    ["nobody knows", () => `?id=${idOf("nothing")}`],
    ["belongs to a person", () => `?id=${idOf("Ravi")}`],
    ["is missing", () => ""],
  ])("says so when the account in the address %s", async (_, search) => {
    window.history.replaceState(null, "", `${pathname}${search()}`)
    open(
      <WithAddress>
        <AccountScreen />
      </WithAddress>,
    )
    await says("This account is not there.")
    await expect
      .element(page.getByRole("link", { name: "See all accounts" }))
      .toHaveAttribute("href", "/money/accounts")
    expect(behind.server.asked(moneyContracts.account)).toEqual([])
  })

  it("keeps the rest when its past cannot be read, and tries again", async () => {
    behind.server.on(moneyContracts.account, () => refuse("busy", "The app is busy."))
    await show("Main bank")
    await partSays("Six months", "The app is busy.")
    await expect.poll(() => rows("Entries")).toHaveLength(6)
    await says("₹38,500")
    behind.server.on(moneyContracts.account, (input) => behind.app.oneAccount(input))
    await userEvent.click(part("Six months").getByRole("button", { name: "Try again" }))
    await partSays("Six months", "less than six months ago.")
  })

  it("gives no amount away while they are hidden", async () => {
    setPreferences({ hidden: true })
    for (const name of ["Main bank", "Everyday card", "Bike loan"]) {
      await show(name)
      await partSays("Six months", /than six months ago|grows month by month|than on|The same as/)
      expect(document.body.innerHTML).not.toMatch(/₹\s*(<[^>]*>)*\d/)
    }
  })
})
