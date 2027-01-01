import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { setPreferences } from "@/components/preferences/preferences"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  goalRow,
  idOf,
  itemRow,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { WithAddress } from "../../../../tests/helpers/address"
import {
  behind,
  field,
  gone,
  message,
  open,
  press,
  putBehind,
  screenForEach,
  sheet,
} from "../../../../tests/helpers/entry-screen"
import { refuse } from "../../../../tests/helpers/fake-server"
import { moneyContracts } from "@/modules/money/domain"
import { timelineContracts } from "../domain"
import { PlanScreen } from "."
// Fetched before the first test, so that no test waits for it to be built.
import "./plan-lists"

/*
 * Christmas Day 2026. ₹50,000 in the bank and ₹3,000 on the card. Rent of ₹22,000 is due on the 5th,
 * a gym that is counted on the 9th, and the salary on the 20th of January.
 */
const monthly = (day: number) => ({ repeats: "month", every: 1, day }) as const
const rent = itemRow("Rent", {
  ...{ amount: 22_000_00, categoryId: categoryOf("House").id },
  ...{ rule: monthly(5), startsOn: "2027-01-05" },
})
const gym = itemRow("Gym", {
  ...{ amount: 1_500_00, label: "subscription", categoryId: categoryOf("Subscriptions").id },
  ...{ rule: monthly(9), startsOn: "2027-01-09", tracksUse: true },
})
const paper = itemRow("Paper", {
  ...{ amount: 1_200_00, label: "subscription", categoryId: categoryOf("Subscriptions").id },
  rule: { repeats: "year", every: 1, day: 8 },
  startsOn: "2027-08-08",
})
const salary = itemRow("Salary", {
  ...{ amount: 80_000_00, entryKind: "in", label: "income", isMainIncome: true },
  ...{ categoryId: categoryOf("Salary").id, rule: monthly(20), startsOn: "2027-01-20" },
})
const holding = (bank: number) => ({
  accounts: [accountRow("Main bank"), cardRow("Everyday card", { position: 1 })],
  balanceChecks: [checkRow("Main bank", bank), checkRow("Everyday card", -3_000_00)],
  settings: [settingsRow({ cushion: 5_000_00, payAccountId: idOf("Main bank") })],
  items: [rent, gym, paper, salary],
})

screenForEach(holding(50_000_00))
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
const partSays = (name: string, text: string | RegExp) =>
  expect.poll(() => words(part(name))).toMatch(text)
const show = () => {
  open(
    <WithAddress>
      <PlanScreen />
    </WithAddress>,
  )
}
const log = (weekOf: string, count: number) =>
  behind.app.logUse({ itemId: gym.id, weekOf: weekOf as "2026-12-21", count, version: 0 })

describe("the bar", () => {
  it("says what all the money is for, with the figure of Home", async () => {
    show()
    await says(/Safe to spend₹18,500₹18,500until payday, about ₹711 a day/)
    await says(/Bills ₹23,500Cards ₹3,000Cushion ₹5,000Safe ₹18,500/)
    await expect
      .element(page.getByRole("img", { name: /^What your money is for/ }))
      .toHaveAccessibleName("What your money is for: Bills 47%, Cards 6%, Cushion 10%, Safe 37%")
  })

  it("lets the cushion shrink first, and says how short it is", async () => {
    await putBehind(holding(28_500_00))
    show()
    await says(/Safe to spend₹0₹0₹3,000 short/)
    await says(/Bills ₹23,500Cards ₹3,000Cushion ₹2,000Safe ₹0/)
  })

  it("says that bills and cards alone are more than there is", async () => {
    await putBehind(holding(20_000_00))
    show()
    await says("Bills and cards are ₹6,500 more than you have")
    await says(/Bills ₹23,500Cards ₹3,000Cushion ₹0Safe ₹0/)
  })
})

describe("coming up", () => {
  it("has what will go out, and leaves income to its own page", async () => {
    show()
    await partSays("Coming up", /5 Jan.*Rent.*−₹22,000.*8 Jan.*Everyday card bill.*9 Jan.*Gym/)
    expect(words(part("Coming up"))).not.toContain("Salary")
  })

  it("has what comes back from the savings, as that is no income", async () => {
    await putBehind({
      items: [
        itemRow("Pocket money", {
          ...({ entryKind: "move", label: "move" } as const),
          ...{ accountId: idOf("Savings"), toAccountId: idOf("Main bank") },
          ...{ amount: 5_000_00, startsOn: "2027-01-02" },
        }),
        itemRow("Interest", {
          ...({ entryKind: "in", label: "income", accountId: idOf("Savings") } as const),
          ...{ amount: 900_00, startsOn: "2027-01-03", categoryId: categoryOf("Salary").id },
        }),
      ],
      accounts: [
        accountRow("Main bank"),
        accountRow("Savings", { position: 1, typeId: typeOf("Savings").id }),
      ],
      balanceChecks: [checkRow("Main bank", 50_000_00), checkRow("Savings", 20_000_00)],
    })
    show()
    await partSays("Coming up", /2 Jan.*Pocket money.*\+₹5,000/)
    expect(words(part("Coming up"))).not.toContain("Interest")
  })

  it("opens what it is about", async () => {
    show()
    await expect
      .element(part("Coming up").getByRole("link", { name: /Everyday card bill/ }))
      .toHaveAttribute("href", `/money/accounts?show=${idOf("Everyday card")}`)
    await userEvent.click(part("Coming up").getByRole("button", { name: /Rent/ }))
    await expect.element(sheet("Rent")).toBeVisible()
  })

  it("leads to the account of a loan, where its payment is changed", async () => {
    const loan = itemRow("Bike payment", {
      ...({ entryKind: "move", label: "loan", toAccountId: idOf("Bike loan") } as const),
      ...{ amount: 4_000_00, startsOn: "2027-01-05" },
    })
    await putBehind({
      items: [loan],
      accounts: [
        accountRow("Main bank"),
        accountRow("Bike loan", { position: 1, typeId: typeOf("Loan").id }),
      ],
      balanceChecks: [checkRow("Main bank", 50_000_00), checkRow("Bike loan", -90_000_00)],
    })
    show()
    await expect
      .element(part("Coming up").getByRole("link", { name: /Bike payment/ }))
      .toHaveAttribute("href", `/money/account?id=${idOf("Bike loan")}`)
  })

  it("adds a bill, and leads to everything that repeats", async () => {
    show()
    await expect
      .element(page.getByRole("link", { name: "Bills and subscriptions" }))
      .toHaveAttribute("href", "/money/bills")
    await press("Add bill")
    await expect.element(sheet("New bill")).toBeVisible()
  })

  it("says what it is good for while there is nothing", async () => {
    await putBehind({
      ...holding(50_000_00),
      items: [salary],
      balanceChecks: [checkRow("Main bank", 50_000_00), checkRow("Everyday card", 0)],
    })
    show()
    await partSays("Coming up", "Nothing planned in the next 30 days")
    await partSays("Subscriptions", /Films, music, storage/)
  })
})

describe("subscriptions", () => {
  it("have a price, their next charge and what they cost together", async () => {
    show()
    await partSays("Subscriptions", /9 Jan ?Gym Monthly₹1,500.*8 Aug ?Paper Yearly₹1,200/)
    await partSays("Subscriptions", "₹1,600 a month")
  })

  it("make no judgement until three of the last four weeks are known", async () => {
    await log("2026-11-23", 2)
    await log("2026-11-30", 1)
    show()
    await partSays("Subscriptions", /Gym Monthly₹1,500/)
  })

  it("say what each use costs", async () => {
    await log("2026-11-23", 2)
    await log("2026-11-30", 1)
    await log("2026-12-14", 3)
    show()
    await partSays(
      "Subscriptions",
      "Monthly, used 8 times in the last 4 weeks, about ₹188 each time",
    )
    await userEvent.click(part("Subscriptions").getByRole("button", { name: /Gym/ }))
    await press("Used it today")
    await expect
      .poll(() => words(sheet("Gym")))
      .toContain("In the last 4 weeks9 times, about ₹167 each time")
    await press("Keep it")
    await gone("Gym")
    await partSays("Subscriptions", "used 9 times in the last 4 weeks, about ₹167 each time")
  })

  it("say how often one that is paid once was used, and no cost", async () => {
    const once = { ...gym, rule: { repeats: "once" }, startsOn: "2027-01-09" } as const
    await putBehind({ ...holding(50_000_00), items: [once] })
    for (const week of ["2026-11-30", "2026-12-07", "2026-12-14"]) await log(week, 3)
    show()
    await partSays("Subscriptions", /Gym Once, used 12 times in the last 4 weeks₹1,500/)
    await userEvent.click(part("Subscriptions").getByRole("button", { name: /Gym/ }))
    await expect.poll(() => words(sheet("Gym"))).toMatch(/In the last 4 weeks12 times(?!,)/)
  })

  it("say that one was not used", async () => {
    for (const week of ["2026-11-30", "2026-12-07", "2026-12-14"]) await log(week, 0)
    show()
    await partSays("Subscriptions", "Monthly, not used in the last 4 weeks")
  })
})

describe("what is not known", () => {
  it("has no bar while it is on its way or cannot be read", async () => {
    behind.server.on(timelineContracts.home, () => refuse("busy", "The app is busy."))
    show()
    await says("Not known yet")
    await says("The app is busy.")
    expect(page.getByRole("img").elements()).toEqual([])
    expect(document.body.textContent).not.toContain("₹")
    behind.server.on(timelineContracts.home, behind.app.home)
    await press("Try again")
    await says("Safe to spend₹18,500")
  })

  it("is only the figure when no account counts, and what is planned is there still", async () => {
    await putBehind({
      ...holding(50_000_00),
      accounts: [
        accountRow("Main bank", { counts: false }),
        accountRow("Savings", { position: 1, typeId: typeOf("Savings").id }),
      ],
      balanceChecks: [checkRow("Main bank", 50_000_00), checkRow("Savings", 6_000_00)],
      items: [rent, gym],
      goals: [goalRow("Bike", { opening: 7_000_00 })],
    })
    show()
    await says("Not known yetAdd the account you spend from")
    expect(page.getByRole("img").elements()).toEqual([])
    await partSays("Coming up", /5 Jan.*Rent.*₹22,000/)
    await partSays("Subscriptions", /Gym/)
    await partSays("Saving for", "Your goals hold ₹1,000 more than you have set aside.")
    await expect.element(part("Budgets")).toBeVisible()
  })

  it("asks for an account when there is none", async () => {
    await putBehind({ accounts: [], balanceChecks: [], categories: [] })
    show()
    await says("Not known yet")
    await expect
      .element(page.getByRole("link", { name: "Add an account" }))
      .toHaveAttribute("href", "/settings/accounts")
  })
})

it("gives no amount away while amounts are hidden", async () => {
  setPreferences({ hidden: true })
  show()
  await partSays("Subscriptions", "Gym")
  await says("Bills ₹••••")
  expect(document.body.textContent).not.toMatch(/₹ ?\d|\d%/)
})

it("says not which is more while amounts are hidden", async () => {
  await putBehind(holding(20_000_00))
  setPreferences({ hidden: true })
  show()
  await says("Bills ₹••••")
  expect(document.body.textContent).not.toMatch("more than")
})

describe("a bill that is changed twice", () => {
  const rentStored = async () => {
    const { items } = await behind.app.snapshot()
    return items.find(({ item }) => item.id === rent.id)?.item
  }
  const moveRent = async () => {
    show()
    await userEvent.click(part("Coming up").getByRole("button", { name: /Rent/ }))
    await userEvent.fill(sheet("Rent").getByLabelText("Due next on"), "2027-01-12")
  }

  it("keeps the first change when the second is made before that is seen", async () => {
    await moveRent()
    behind.server.on(timelineContracts.moneySnapshot, () => new Promise(() => undefined))
    await press("Save changes")
    await gone("Rent")
    await expect.poll(message).toBe("Rent saved")
    await userEvent.click(part("Coming up").getByRole("button", { name: /Rent/ }))
    await userEvent.fill(field("Name"), "House rent")
    await press("Save changes")
    await expect.poll(() => behind.server.asked(timelineContracts.saveItem)).toHaveLength(2)
    await expect.poll(message).not.toBe("Rent saved")
    expect(await rentStored()).toMatchObject({ name: "Rent", startsOn: "2027-01-12" })
  })

  it("shows nothing old of it when the figures could not be read again", async () => {
    await moveRent()
    behind.server.on(timelineContracts.moneySnapshot, () => refuse("rule", "Try later."))
    await press("Save changes")
    await gone("Rent")
    await expect.poll(message).toBe("Rent saved")
    await userEvent.click(part("Coming up").getByRole("button", { name: /Rent/ }))
    await expect.poll(() => words(sheet("Rent"))).toMatch(/Try later\. ?Try again/)
    behind.server.on(timelineContracts.moneySnapshot, behind.app.snapshot)
    await userEvent.click(sheet("Rent").getByRole("button", { name: "Try again" }))
    await userEvent.fill(field("Name"), "House rent")
    await press("Save changes")
    await expect.poll(message).toBe("House rent saved")
    expect(await rentStored()).toMatchObject({ name: "House rent", startsOn: "2027-01-12" })
  })
})

describe("a sheet whose facts cannot be read", () => {
  const readAgain = async (mend: () => void) => {
    show()
    await press("Add bill")
    await expect.poll(() => words(sheet("New bill"))).toMatch(/Try later\. ?Try again/)
    mend()
    await userEvent.click(sheet("New bill").getByRole("button", { name: "Try again" }))
    await expect.element(field("Name")).toBeVisible()
  }

  it("says so and tries again: the figures", async () => {
    behind.server.on(timelineContracts.moneySnapshot, () => refuse("rule", "Try later."))
    await readAgain(() => {
      behind.server.on(timelineContracts.moneySnapshot, behind.app.snapshot)
    })
  })

  it("tries both again with one press", async () => {
    behind.server.on(timelineContracts.moneySnapshot, () => refuse("rule", "Try later."))
    behind.server.on(moneyContracts.lists, () => refuse("rule", "Try later."))
    await readAgain(() => {
      behind.server.on(timelineContracts.moneySnapshot, behind.app.snapshot)
      behind.server.on(moneyContracts.lists, behind.app.lists)
    })
  })

  it("says so and tries again: the lists", async () => {
    behind.server.on(moneyContracts.lists, () => refuse("rule", "Try later."))
    await readAgain(() => {
      behind.server.on(moneyContracts.lists, behind.app.lists)
    })
  })
})
