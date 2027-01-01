import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { page } from "vitest/browser"
import { setPreferences } from "@/components/preferences/preferences"
import { timelineContracts } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import { categoryOf, checkRow, entryRow, idOf, itemRow } from "../../../../tests/fixtures/lists"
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
import { IncomeScreen } from "."
// Fetched before the first test, so that no test waits for it to be built.
import "./income-lists"

/*
 * Christmas Day 2026, in months from payday, the last day. December so far: ₹50,000 of salary, rent of ₹8,000 as
 * a bill, ₹900 of food, ₹4,000 for the bike and ₹6,000 to savings. November: ₹40,000 in, ₹10,000 out.
 */
const start = "2026-10-01"
const [food, house, salary] = [categoryOf("Food"), categoryOf("House"), categoryOf("Salary")]
const rent = itemRow("Rent", {
  ...{ categoryId: house.id, amount: 8_000_00, startsOn: "2027-01-05" },
})
const pay = itemRow("Salary", {
  ...{ entryKind: "in", label: "income", amount: 50_000_00, isMainIncome: true },
  ...{ categoryId: salary.id, startsOn: "2026-12-31" },
  rule: { repeats: "month", every: 1, day: 31 },
})
const moved = (name: string, to: string, amount: number) =>
  entryRow(name, {
    ...{ kind: "move", categoryId: null, toAccountId: idOf(to), amount, date: "2026-12-08" },
  })
const inDecember = [
  entryRow("Pay", {
    ...{ kind: "in", note: "Pay", amount: 50_000_00, date: "2026-12-01", categoryId: salary.id },
  }),
  entryRow("Rent of December", {
    ...{ date: "2026-12-05", note: "Rent", amount: 8_000_00 },
    ...{ categoryId: house.id, itemId: rent.id },
  }),
  entryRow("Lunch", { note: "Lunch", amount: 900_00, categoryId: food.id, date: "2026-12-21" }),
  moved("To the bike", "Bike loan", 4_000_00),
  moved("To savings", "Savings", 6_000_00),
]
const inNovember = [
  entryRow("Old pay", {
    ...{ kind: "in", note: "Old pay", amount: 40_000_00, date: "2026-11-02" },
    categoryId: salary.id,
  }),
  entryRow("Sofa", { note: "Sofa", amount: 10_000_00, date: "2026-11-10", categoryId: house.id }),
]
const since = (trackingSince: DateKey) => ({
  settings: [
    settingsRow({
      ...{ trackingSince, payAccountId: idOf("Main bank"), incomeAccountId: idOf("Main bank") },
    }),
  ],
})
const behindIt = {
  ...since(start),
  balanceChecks: ["Main bank", "Everyday card", "Cash", "Bike loan", "Savings", "Ravi"].map(
    (name) => checkRow(name, name === "Main bank" ? 50_000_00 : 0, { date: start }),
  ),
  items: [rent, pay],
  transactions: [...inNovember, ...inDecember],
}

screenForEach(behindIt)
const { pathname } = window.location
const cleanAddress = () => {
  window.history.replaceState(null, "", pathname)
}
beforeEach(cleanAddress)
afterEach(cleanAddress)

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
const show = () => {
  open(
    <WithAddress>
      <IncomeScreen buttons={<p>The three buttons</p>} />
    </WithAddress>,
  )
}

describe("this month", () => {
  it("says what came in and what is not spent yet", async () => {
    show()
    await says("Received this month₹50,000₹50,000₹31,100 not spent yet")
    await says("The three buttons")
    await partSays("Came in", /Pay.*₹50,000/)
    await expect
      .element(part("Came in").getByRole("link", { name: "All income" }))
      .toHaveAttribute("href", "/money/entries?show=in")
  })

  it("adds the parts up to the income, and leaves those of nothing out of the bar", async () => {
    show()
    await partSays(
      "Where it goes",
      /Bills and subscriptions₹8,000Everyday spending₹900Debt payments₹4,000Saved₹6,000Lent₹0Not spent yet₹31,100$/,
    )
    await expect
      .element(part("Where it goes").getByRole("img"))
      .toHaveAccessibleName(
        "Where it goes: Bills and subscriptions 16%, Everyday spending 2%, Debt payments 8%, Saved 12%, Not spent yet 62%",
      )
  })

  it("keeps a part below zero in the list alone", async () => {
    const back = entryRow("From savings", {
      ...{ kind: "move", categoryId: null, accountId: idOf("Savings") },
      ...{ toAccountId: idOf("Main bank"), amount: 9_000_00, date: "2026-12-20" },
    })
    await putBehind({ ...behindIt, transactions: [...inDecember, back] })
    show()
    await partSays("Where it goes", "Saved−₹3,000")
    await expect
      .element(part("Where it goes").getByRole("img"))
      .toHaveAccessibleName(/^((?!Saved).)*$/)
  })

  it("says by how much more went out than came in", async () => {
    const car = entryRow("Car", { note: "Car", amount: 60_000_00, date: "2026-12-22" })
    await putBehind({ ...behindIt, transactions: [...inDecember, car] })
    show()
    await says("₹50,000₹28,900 more went out")
    await partSays("Where it goes", "Not spent yet−₹28,900")
  })
})

describe("what is expected", () => {
  it("has its day, and is in no figure", async () => {
    show()
    await partSays("Expected next", /Salary ?Thursday 31 Dec, in 6 days\+₹50,000/)
    await says("Received this month₹50,000")
    const { accounts } = await behind.app.lists()
    expect(accounts.find(({ name }) => name === "Main bank")?.balance).toBe(1_11_100_00)
  })

  it("says that a salary is not in yet", async () => {
    await putBehind({ ...behindIt, items: [{ ...pay, startsOn: "2026-12-23" }] })
    show()
    await partSays("Expected next", /Salary ?Wednesday 23 Dec, not in yet\+₹50,000/)
  })

  it("asks for a salary when there is nothing", async () => {
    await putBehind({ ...behindIt, items: [rent] })
    show()
    await partSays("Expected next", /Nothing expected ?Add your salary as money in that repeats/)
  })

  it("says when it cannot be read", async () => {
    behind.server.on(timelineContracts.home, () => refuse("busy", "The app is busy."))
    show()
    await partSays("Expected next", "The app is busy.")
  })
})

describe("six months", () => {
  const month = (name: RegExp) => page.getByRole("radio", { name })

  it("opens a month by its bars, with what was kept of it", async () => {
    show()
    await expect
      .element(month(/^December, Came in ₹50,000, Went out ₹12,900$/))
      .toHaveAttribute("aria-checked", "true")
    await month(/^November/).click()
    await says("Received in November₹40,000₹40,000₹30,000 kept, 75%")
    expect(window.location.search).toBe("?month=2026-10-31")
    await partSays("Came in", "Old pay")
    await partSays("Where it goes", "Kept₹30,000")
    await noPart("Expected next")
    await press("Month after")
    await says("Received this month")
  })

  it("says that a month is not known", async () => {
    await putBehind({ ...behindIt, ...since("2026-12-01"), transactions: inDecember })
    show()
    await expect.element(month(/^September, Not known$/)).toBeInTheDocument()
  })

  it("says when they cannot be read, beside the figure that can", async () => {
    behind.server.on(moneyContracts.history, () => refuse("busy", "The app is busy."))
    show()
    await says("Received this month₹50,000")
    await partSays("Six months", "The app is busy.")
  })
})

describe("what is not known", () => {
  it("has no figure while the month is on its way", async () => {
    behind.server.on(moneyContracts.month, () => new Promise(() => undefined))
    show()
    await says("Working it out")
    saysNot("Received this month₹")
  })

  it("says why there is none, and asks again", async () => {
    behind.server.on(moneyContracts.month, () => refuse("busy", "The app is busy."))
    show()
    await says("Not known yet")
    behind.server.on(moneyContracts.month, behind.app.month)
    await press("Try again")
    await says("Received this month₹50,000")
  })

  it("asks for an account when there is none", async () => {
    await putBehind({ accounts: [], balanceChecks: [], categories: [] })
    show()
    await says("Not known yet")
    await expect
      .element(page.getByRole("link", { name: "Add an account" }))
      .toHaveAttribute("href", "/settings/accounts")
    saysNot("₹")
  })

  it("says of the month in which somebody began that only what was added is known", async () => {
    await putBehind({ ...behindIt, ...since("2026-12-04"), transactions: inDecember.slice(1) })
    show()
    await says("Received this month₹0₹0₹18,900 more went out, by what you added here")
    await partSays("Came in", "Nothing received yet.")
  })

  it("claims no first day for what was added from before somebody began", async () => {
    // The salary of 1 December was added on the 4th.
    await putBehind({ ...behindIt, ...since("2026-12-04") })
    show()
    await says("₹31,100 not spent yet, by what you added here")
    saysNot("since 4 Dec")
  })

  it("says of an earlier month that only what was added is known", async () => {
    await putBehind({ ...behindIt, ...since("2026-12-04") })
    show()
    await month("November")
    await says("Received in November₹40,000₹40,000₹30,000 kept, 75%, by what you added here")
  })
})

it("does not say which way it went while amounts are hidden, nor any share", async () => {
  setPreferences({ hidden: true })
  show()
  await says("₹•••• left or short")
  await month("November")
  await says(/Received in November.*₹•••• left or short/)
  saysNot(/₹ ?\d|\d%/)
})

const month = async (name: string) => {
  await page.getByRole("radio", { name: new RegExp(`^${name}`) }).click()
  await expect.element(button("Month after")).toHaveAttribute("aria-disabled", "false")
}
