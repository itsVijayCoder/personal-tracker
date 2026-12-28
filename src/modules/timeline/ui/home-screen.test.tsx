import { afterEach, describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { closeApp } from "@/client/changes"
import { restHome } from "@/client/stores/home"
import { useLock } from "@/client/stores/lock"
import { setPreferences } from "@/components/preferences/preferences"
import { EntryButtons } from "@/modules/entry/ui"
import { moneyContracts } from "@/modules/money/domain"
import {
  behind,
  button,
  message,
  open,
  pick,
  press,
  putBehind,
  screenForEach,
  type,
} from "../../../../tests/helpers/entry-screen"
import { refuse } from "../../../../tests/helpers/fake-server"
import { accountRow, categoryOf, checkRow, itemRow } from "../../../../tests/fixtures/lists"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { timelineContracts } from "../domain"
import { HomeScreen } from "./home-screen"
// Fetched before the first test, so that no test waits for it to be built.
import "./home-lists"

/*
 * Christmas Day 2026, a Friday, on the lists of the Add screen: ₹31,721 in the bank and in cash,
 * ₹1,801 owed on the card, and payday on Thursday. With rent of ₹8,000 on Tuesday that leaves
 * 31,721 - 8,000 - 1,801 - 10,000 = ₹11,920.
 */
const once = { rule: { repeats: "once" } } as const
const rent = itemRow("Rent", {
  ...{ ...once, amount: 8_000_00, startsOn: "2026-12-29" },
  categoryId: categoryOf("House").id,
})
const salary = itemRow("Salary", {
  ...{ amount: 80_000_00, entryKind: "in", label: "income", isMainIncome: true },
  ...{ categoryId: categoryOf("Salary").id, startsOn: "2026-12-31" },
  rule: { repeats: "month", every: 1, day: 31 },
})

screenForEach({ items: [rent, salary] })
afterEach(() => {
  restHome()
  useLock.setState({ state: "open" })
})

const slider = page.getByRole("slider")
const part = (name: string) => page.getByRole("region", { name })
const textOf = (where: { query: () => Element | null }) => where.query()?.textContent ?? ""
const says = (words: string | RegExp) =>
  expect.poll(() => document.body.textContent.replaceAll(" ", " ")).toMatch(words)
const saysNot = (words: string) => {
  expect(document.body.textContent).not.toContain(words)
}
const show = async () => {
  open(
    <>
      <HomeScreen />
      <EntryButtons />
    </>,
  )
  await expect.element(slider).toBeVisible()
}
/** Presses a key on the line. */
const key = (name: string) => {
  slider.element().dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }))
}

describe("at rest", () => {
  it("says what is safe to spend, how long it lasts and what is coming", async () => {
    await show()
    await says("Safe to spend How?₹11,920₹11,920until payday, about ₹1,986 a day")
    await expect.element(slider).toHaveAttribute("aria-valuetext", "Today, ₹11,920 safe to spend")
    await expect.poll(() => textOf(part("Coming up"))).toMatch(/29 DecRent−₹8,000.*Salary\+₹80,000/)
    await expect.poll(() => textOf(part("At a glance"))).toBe("At a glanceMoney ₹0 spent today")
    await expect.element(part("Added today")).not.toBeInTheDocument()
    expect(behind.server.asked(timelineContracts.home)).toHaveLength(1)
  })

  it("draws the sky as warm as the figure is tight", async () => {
    await putBehind({ items: [{ ...rent, amount: 25_000_00 }, salary] })
    await show()
    await says("₹5,080 short on Tuesday")
    const sky = document.querySelector<HTMLElement>("[data-slot=sky]")
    expect(sky?.style.getPropertyValue("--warmth")).toBe("1")
  })
})

describe("before the figure is known", () => {
  it("shows no figure at all, and none of before after a lock", async () => {
    const { promise, resolve } = Promise.withResolvers<undefined>()
    const { home } = behind.app
    behind.server.on(timelineContracts.home, async () => {
      await promise
      return home()
    })
    open(<HomeScreen />)
    await says("Working it out")
    saysNot("₹")
    resolve(undefined)
    await says("₹11,920")
    behind.server.on(timelineContracts.home, () => new Promise(() => undefined))
    closeApp(behind.client, "locked")
    await says("Working it out")
    saysNot("₹")
  })

  it("says why there is none, and asks again", async () => {
    behind.server.on(timelineContracts.home, () => refuse("busy", "The app is busy."))
    open(<HomeScreen />)
    await says("Not known yetThe app is busy.")
    saysNot("₹")
    behind.server.on(timelineContracts.home, behind.app.home)
    await press("Try again")
    await says("₹11,920")
  })

  it("asks for an account instead of calling it ₹0", async () => {
    await putBehind({ accounts: [], balanceChecks: [], settings: [settingsRow()] })
    open(<HomeScreen />)
    await says("Not known yetAdd the account you spend from")
    saysNot("₹")
    await expect
      .element(page.getByRole("link", { name: "Add an account" }))
      .toHaveAttribute("href", "/settings/accounts")
  })
})

describe("a day ahead", () => {
  it("is its balance and only what it holds, until somebody goes back", async () => {
    await show()
    for (let day = 0; day < 4; day++) key("ArrowRight")
    await says("Tuesday 29 Dec₹23,721balance that day, 2 days to payday")
    await expect.poll(() => textOf(part("Tuesday 29 Dec"))).toMatch(/Rent−₹8,000$/)
    await expect.element(part("Coming up")).not.toBeInTheDocument()
    key("ArrowRight")
    await says("Nothing planned.")
    key("ArrowRight")
    await says("Thursday 31 Dec₹1,03,721Payday")
    await press("Back to today")
    await says("Safe to spend How?₹11,920")
    await expect.element(slider).toHaveAttribute("aria-valuenow", "0")
    await expect.element(part("Coming up")).toBeVisible()
  })

  it("is told how to reach only until somebody has done it", async () => {
    await show()
    const isShown = () => getComputedStyle(page.getByText(/^Drag to look ahead/).element()).opacity
    expect(isShown()).toBe("1")
    key("ArrowRight")
    await expect.poll(isShown).toBe("0")
    await press("Back to today")
    expect(isShown()).toBe("0")
  })
})

it("explains the figure, line by line", async () => {
  await show()
  await press("Safe to spend How?")
  const dialog = page.getByRole("dialog", { name: "How this is worked out" })
  await expect
    .poll(() => textOf(dialog))
    .toContain(
      "Until payday on Thursday.Main bank₹31,221Cash₹500Bills up to Tue, 29 Dec−₹8,000" +
        "Owed on Everyday card−₹1,801Your cushion−₹10,000Safe to spend₹11,920",
    )
  await press("Got it")
  await expect.element(dialog).not.toBeInTheDocument()
})

describe("something new", () => {
  const spend = async () => {
    await userEvent.click(button("Expense"))
    await type("500")
    await pick("Food")
    await press("Save ₹500")
  }

  it("moves the figure before the server has answered", async () => {
    const { promise, resolve } = Promise.withResolvers<undefined>()
    const { saveEntry } = behind.app
    behind.server.on(moneyContracts.saveEntry, async (input) => {
      await promise
      return saveEntry(input)
    })
    await show()
    await spend()
    await says("₹11,420")
    // The sheet covers it until the answer.
    await says("₹500 spent today")
    await says("Added todayFood₹500")
    expect(message()).toBeUndefined()
    resolve(undefined)
    await expect.poll(message).toMatch(/^₹500/)
    await says("₹11,420")
  })

  it("moves it back when it is refused", async () => {
    behind.server.on(moneyContracts.saveEntry, () => refuse("invalid", "That is not possible."))
    await show()
    await spend()
    await says("That is not possible.")
    await says("₹11,920")
    await expect.element(part("Added today")).not.toBeInTheDocument()
  })
})

it("keeps every amount hidden while amounts are", async () => {
  setPreferences({ hidden: true })
  await show()
  await expect.element(part("Coming up")).toBeInTheDocument()
  key("ArrowRight")
  key("ArrowLeft")
  const spoken = slider.element().getAttribute("aria-valuetext") ?? ""
  expect(`${document.body.textContent} ${spoken}`).not.toMatch(/₹[\d,]/)
})

it("opens on today again after it was left", async () => {
  await putBehind({
    accounts: [accountRow("Main bank")],
    balanceChecks: [checkRow("Main bank", 0)],
  })
  await show()
  key("ArrowRight")
  open(<p>Elsewhere</p>)
  await show()
  await expect.element(slider).toHaveAttribute("aria-valuenow", "0")
})
