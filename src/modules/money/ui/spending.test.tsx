import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { setPreferences } from "@/components/preferences/preferences"
import type { DateKey } from "@/shared/date"
import { formatAmount } from "@/shared/money"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  startTypes,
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
} from "../../../../tests/helpers/entry-screen"
import { refuse } from "../../../../tests/helpers/fake-server"
import { moneyContracts } from "../domain"
import { SpendingScreen } from "."
// Fetched before the first test, so that no test waits for it to be built.
import "./spending-lists"

/*
 * Christmas Day 2026, a Friday, in months from the 1st. December so far: rent of ₹8,000 as a bill,
 * ₹900 of food on the card and ₹300 of travel in cash. November up to the 25th: rent of ₹8,000 and
 * ₹500 of food, and ₹700 more after that day.
 */
const start = "2026-10-01"
const checks = [
  checkRow("Main bank", 50_000_00, { date: start }),
  checkRow("Everyday card", 0, { date: start }),
  checkRow("Cash", 5_000_00, { date: start }),
  checkRow("Bike loan", 0, { date: start }),
  checkRow("Savings", 0, { date: start }),
  checkRow("Ravi", 0, { date: start }),
]
const [food, travel, house] = [categoryOf("Food"), categoryOf("Travel"), categoryOf("House")]
const rent = itemRow("Rent", {
  ...{ categoryId: house.id, amount: 8_000_00, startsOn: "2027-01-05" },
})
const rentOn = (date: "2026-11-05" | "2026-12-05") =>
  entryRow(`Rent of ${date}`, {
    ...{ date, note: "Rent", amount: 8_000_00, categoryId: house.id, itemId: rent.id },
  })
const lunch = entryRow("Lunch", {
  ...{ note: "Lunch", amount: 600_00, categoryId: food.id, accountId: idOf("Everyday card") },
  date: "2026-12-21",
})
const inNovember = [
  rentOn("2026-11-05"),
  entryRow("Snacks", { note: "Snacks", amount: 500_00, date: "2026-11-10", categoryId: food.id }),
  entryRow("Late", { note: "Late", amount: 700_00, date: "2026-11-28", categoryId: food.id }),
]
const inDecember = [
  rentOn("2026-12-05"),
  lunch,
  entryRow("Coffee", { ...lunch, id: idOf("Coffee"), note: "Coffee", amount: 300_00 }),
  entryRow("Auto", {
    ...{ note: "Auto", amount: 300_00, categoryId: travel.id, accountId: idOf("Cash") },
    date: "2026-12-25",
  }),
]
/** Tracked since this day. */
const since = (trackingSince: DateKey) => ({
  settings: [
    settingsRow({
      ...{ trackingSince, payAccountId: idOf("Main bank"), incomeAccountId: idOf("Main bank") },
    }),
  ],
})
const behindIt = {
  ...since(start),
  balanceChecks: checks,
  items: [rent],
  transactions: [...inNovember, ...inDecember],
}

screenForEach(behindIt)
const { pathname } = window.location
const cleanAddress = () => {
  window.history.replaceState(null, "", pathname)
}
beforeEach(cleanAddress)
afterEach(cleanAddress)

const slider = page.getByRole("slider")
const part = (name: string) => page.getByRole("region", { name, exact: true })
const words = (where: { query: () => Element | null }) =>
  (where.query()?.textContent ?? "").replaceAll(/\s+/g, " ")
const says = (text: string | RegExp) =>
  expect.poll(() => words({ query: () => document.body })).toMatch(text)
const saysNot = (text: string | RegExp) => {
  expect(words({ query: () => document.body })).not.toMatch(text)
}
const partSays = (name: string, text: string | RegExp) =>
  expect.poll(() => words(part(name))).toMatch(text)
const noPart = (name: string) => expect.element(part(name)).not.toBeInTheDocument()
const draw = (buttons: ReactNode = null) => {
  open(
    <WithAddress>
      <SpendingScreen buttons={buttons} />
    </WithAddress>,
  )
}
const show = async () => {
  draw()
  await expect.element(part("Where it went")).toBeVisible()
}
const key = async (name: string) => {
  slider.element().focus()
  await userEvent.keyboard(`{${name}}`)
}

describe("this month", () => {
  it("says what was spent, on what and from where", async () => {
    await show()
    await says("Spent this month₹9,200₹9,2001 Dec to 31 Dec")
    await expect.element(slider).toHaveAttribute("aria-valuetext", "Whole month")
    await partSays("Where it went", /House ?₹8,000.*Food ?₹900.*Travel ?₹300/)
    await partSays(
      "How you paid",
      /Main bank.*₹8,000.*Everyday card.*₹900 owed now₹900.*Cash.*₹300/,
    )
    await expect
      .element(part("How you paid").getByRole("img"))
      .toHaveAccessibleName("How you paid: Main bank 87%, Everyday card 10%, Cash 3%")
  })

  it("leaves bills out of the bars, so that rent does not flatten the rest", async () => {
    await show()
    const rows = page.getByRole("row", { includeHidden: true }).elements()
    const amountOf = (day: string) =>
      rows.find((row) => row.textContent.includes(day))?.lastElementChild?.textContent
    expect(amountOf("Saturday 5 December")).toBe("₹0")
    expect(amountOf("Monday 21 December")).toBe("₹900")
  })

  it("shows today against today's share, as on Home", async () => {
    await show()
    const { snapshot } = await behind.app.home()
    expect(snapshot.everydayToday).toEqual({ [idOf("Cash")]: 300_00 })
    await partSays("Today", /^TodayAll entries₹300₹[\d,]+ left today.*Auto/)
    await expect
      .element(part("Today").getByRole("link", { name: "All entries" }))
      .toHaveAttribute("href", "/money/entries")
  })

  it("says by how much today went over its share", async () => {
    await putBehind({
      ...behindIt,
      transactions: [...inDecember, entryRow("Phone", { amount: 40_000_00, date: "2026-12-25" })],
    })
    await show()
    await partSays("Today", /₹40,300₹[\d,]+ over today’s share/)
    await expect
      .element(part("Today").getByRole("meter"))
      .toHaveAttribute("aria-valuetext", expect.stringContaining("over"))
  })

  it("leads to categories and to what repeats", async () => {
    await show()
    await expect
      .element(page.getByRole("link", { name: "Edit categories" }))
      .toHaveAttribute("href", "/settings/categories")
    await expect
      .element(page.getByRole("link", { name: "Bills and subscriptions" }))
      .toHaveAttribute("href", "/money/bills")
  })
})

describe("a chosen day", () => {
  it("changes the figure and the list, until the whole month is back", async () => {
    await show()
    await key("End")
    await says("Friday 25 Dec₹300everyday spending")
    await key("Home")
    for (let day = 1; day < 5; day++) await userEvent.keyboard("{ArrowRight}")
    await says("Saturday 5 Dec₹8,000with ₹8,000 of bills")
    await partSays("Saturday 5 Dec", /Whole month.*Rent.*₹8,000/)
    await noPart("Today")
    await press("Whole month")
    await says("Spent this month")
    await partSays("Today", "Auto")
  })

  it("says that nothing was added on it", async () => {
    await show()
    await key("Home")
    await says("Tuesday 1 Dec₹0everyday spending")
    await partSays("Tuesday 1 Dec", "Nothing on this day.")
  })

  it("says that more came back than was spent", async () => {
    const back = entryRow("Back", { kind: "back", amount: 1_000_00, date: "2026-12-25" })
    await putBehind({ ...behindIt, transactions: [...inDecember, back] })
    await show()
    await key("End")
    await says("Friday 25 Dec−₹700more came back than you spent")
  })

  it("asks for the entries of a day once the finger rests", async () => {
    await show()
    await key("End")
    for (let day = 0; day < 4; day++) await userEvent.keyboard("{ArrowLeft}")
    await partSays("Monday 21 Dec", /Lunch.*Coffee|Coffee.*Lunch/)
    const asked = behind.server.asked(moneyContracts.entries) as { on?: string }[]
    expect(asked.map(({ on }) => on)).not.toContain("2026-12-23")
  })
})

describe("another month", () => {
  it("opens with the arrow, stays in the address and has its largest expenses", async () => {
    await show()
    await press("Month before")
    await says("Spent in November₹9,200₹9,2001 Nov to 30 Nov")
    expect(window.location.search).toBe("?month=2026-11-01")
    await expect.element(button("Month before")).toHaveFocus()
    await partSays(
      "Biggest in November",
      /Rent ?House, 5 Nov, Main bank₹8,000.*Late.*28 Nov.*₹700.*Snacks/,
    )
    await noPart("Today")
    await press("Month after")
    await says("Spent this month")
    await expect.element(button("Month after")).toHaveAttribute("aria-disabled", "true")
  })

  it("forgets the chosen day", async () => {
    await show()
    await key("End")
    await press("Whole month")
    await key("Home")
    window.history.replaceState(null, "", "?month=2026-11-01")
    await says("Spent in November")
  })

  it("is this month when the address makes no sense", async () => {
    window.history.replaceState(null, "", "?month=soon")
    await show()
    await says("Spent this month")
  })
})

describe("against last month", () => {
  it("compares with the same day, never with a full month", async () => {
    await show()
    // 9,200 now, and 8,500 by 25 November. The 700 of the 28th are left out.
    await partSays("Against last month", "₹700 more than by the same day last month.")
    await partSays("Against last month", "The biggest change is Food, ₹400 more.")
    await partSays("Against last month", /\d+ days with no everyday spending\./)
  })

  it("is not there until last month was tracked from its first day", async () => {
    await putBehind({
      ...behindIt,
      ...since("2026-11-02"),
    })
    await show()
    await noPart("Against last month")
  })
})

describe("money that came back", () => {
  const refund = entryRow("Refund", {
    ...{ kind: "back", note: "Shoes", amount: 1_000_00, date: "2026-12-10" },
    categoryId: categoryOf("Shopping").id,
  })

  it("stands on its own line, and all lines add up to the month", async () => {
    const lost = entryRow("Lost", { accountId: idOf("Ravi"), amount: 250_00, date: "2026-12-11" })
    await putBehind({ ...behindIt, transactions: [...inDecember, refund, lost] })
    await show()
    await says("Spent this month₹8,450")
    await partSays("How you paid", /Cash.*₹300.*Not paid back₹250Refunds−₹1,000$/)
    await press("Show all 5")
    await partSays("Where it went", /No category₹250.*Shopping−₹1,000/)
  })

  it("can be all that happened in a month", async () => {
    await putBehind({ ...behindIt, transactions: [refund] })
    await show()
    await says("Spent this month−₹1,000")
    await partSays("Where it went", "Shopping−₹1,000")
    await partSays("How you paid", /^How you paidRefunds−₹1,000$/)
    await expect.element(part("How you paid").getByRole("img")).not.toBeInTheDocument()
  })
})

describe("what is not known", () => {
  it("has no figure while the month is on its way", async () => {
    behind.server.on(moneyContracts.month, () => new Promise(() => undefined))
    draw(<p>The three buttons</p>)
    await says("Working it out")
    await says("The three buttons")
    saysNot("₹")
  })

  it("says why there is none, and asks again", async () => {
    behind.server.on(moneyContracts.month, () => refuse("busy", "The app is busy."))
    draw()
    await says("Not known yet")
    await says("The app is busy.")
    saysNot("₹")
    behind.server.on(moneyContracts.month, behind.app.month)
    await press("Try again")
    await says("₹9,200")
  })

  it("asks for an account when there is none", async () => {
    await putBehind({ accounts: [], balanceChecks: [], categories: [], accountTypes: startTypes })
    draw()
    await says("Not known yet")
    await expect
      .element(page.getByRole("link", { name: "Add an account" }))
      .toHaveAttribute("href", "/settings/accounts")
    saysNot("₹")
  })

  it("draws nothing for the days before the first check, and says since when", async () => {
    await putBehind({
      ...behindIt,
      ...since("2026-12-20"),
      transactions: [lunch],
    })
    await show()
    await says("Spent this month₹600₹600since 20 Dec, when you began")
    expect(document.querySelectorAll("[data-slot=none]")).toHaveLength(5)
    await key("Home")
    await says("Sunday 20 Dec₹0")
  })

  it("says so when nothing was spent yet", async () => {
    await putBehind({ ...behindIt, transactions: [] })
    await show()
    await says("Spent this month₹0")
    await partSays("Today", "Nothing added yet today.")
    await partSays("Where it went", "Nothing spent yet this month.")
    await noPart("How you paid")
  })
})

it("leads from an account that paid to that account", async () => {
  await show()
  const paid = part("How you paid")
  const [bank, card] = [idOf("Main bank"), idOf("Everyday card")]
  await expect
    .element(paid.getByRole("link", { name: /^Main bank/ }))
    .toHaveAttribute("href", `/money/accounts?show=${bank}`)
  await expect
    .element(paid.getByRole("link", { name: /^Everyday card/ }))
    .toHaveAttribute("href", `/money/accounts?show=${card}`)
})

it("shows a closed account in the months it paid in", async () => {
  await putBehind({
    ...behindIt,
    accounts: [
      accountRow("Main bank", { colour: "blue" }),
      cardRow("Everyday card", { position: 1 }),
      accountRow("Cash", { position: 2, closedAt: 1 }),
    ],
    balanceChecks: checks.slice(0, 3),
  })
  await show()
  await partSays("How you paid", /Cash ?Closed₹300/)
  // It is not among the accounts any more. What it paid still is.
  await expect
    .element(part("How you paid").getByRole("link", { name: /^Cash/ }))
    .toHaveAttribute("href", `/money/account?id=${idOf("Cash")}`)
})

it("does not say which way an amount goes while amounts are hidden", async () => {
  setPreferences({ hidden: true })
  await show()
  await partSays("Today", "₹•••• over or under today’s share")
  await partSays("Against last month", "₹•••• more or less than by the same day last month.")
  await partSays("Against last month", "The biggest change is Food, ₹•••• more or less.")
})

it("gives no amount away while amounts are hidden", async () => {
  setPreferences({ hidden: true })
  await show()
  await partSays("How you paid", "Cash")
  await key("End")
  await partSays("Friday 25 Dec", "Auto")
  await press("Whole month")
  for (const amount of [9_200_00, 8_000_00, 900_00, 300_00, 700_00, 400_00])
    saysNot(formatAmount(amount, { sign: "", grouping: "indian" }))
  saysNot(/₹ ?\d/)
})
