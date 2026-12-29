import { describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { useNotice } from "@/client/stores/notice"
import { setPreferences } from "@/components/preferences/preferences"
import { timelineContracts } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import {
  accountRow,
  billRow,
  cardRow,
  checkRow,
  idOf,
  itemRow,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { WithAddress } from "../../../../tests/helpers/address"
import {
  amount,
  balance,
  behind,
  button,
  field,
  message,
  open,
  press,
  putBehind,
  screenForEach,
  sheet,
} from "../../../../tests/helpers/entry-screen"
import { refuse } from "../../../../tests/helpers/fake-server"
import { answer } from "../../../../tests/helpers/money-server"
import { moneyContracts } from "../domain"
import { AccountsScreen } from "."
// Fetched before the first test, so that no test waits for them to be built.
import "./accounts-below"
import "./check-sheet"

/*
 * Christmas Day 2026. ₹20,000 in the bank, ₹500 in cash and ₹300 short in the wallet. Electricity for
 * ₹1,200 is due today, and the bill of the card, ₹3,500, on 8 January.
 */
const start: DateKey = "2026-12-20"
const behindIt = {
  accounts: [
    accountRow("Main bank", { colour: "blue" }),
    cardRow("Everyday card", { position: 1 }),
    accountRow("Cash", { position: 2, typeId: typeOf("Cash").id }),
  ],
  balanceChecks: [
    checkRow("Main bank", 20_000_00, { date: start }),
    checkRow("Everyday card", -3_500_00, { date: start }),
    checkRow("Cash", 500_00, { date: start }),
  ],
  cardStatements: [billRow("Everyday card", { amount: 3_500_00 })],
  items: [itemRow("Electricity", { startsOn: "2026-12-25", amount: 1_200_00 })],
  settings: [settingsRow({ payAccountId: idOf("Main bank"), incomeAccountId: idOf("Main bank") })],
}
screenForEach(behindIt)

const showing = (name: string) => {
  window.history.replaceState(null, "", `${window.location.pathname}?show=${idOf(name)}`)
  open(
    <WithAddress>
      <AccountsScreen />
    </WithAddress>,
  )
}
const adjust = async (name: string, how = "Adjust") => {
  showing(name)
  await press(how)
}
const bank = sheet("What does Main bank show?")
const row = (name: string) => bank.getByRole("radiogroup", { name })
const say = async (name: string, yes: "Yes" | "No") => {
  await userEvent.click(row(name).getByRole("radio", { name: yes, exact: true }))
}
/** Nothing is chosen, so it has to be answered. */
const isOpen = async (name: string) => {
  await expect.element(row(name).getByRole("radio", { name: "No" })).not.toBeChecked()
}
const figure = (text: string) => userEvent.fill(field("Amount"), text)
const asked = () => behind.server.asked(moneyContracts.checkBalance)
const text = () =>
  (document.querySelector("[role=dialog]")?.textContent ?? "").replaceAll(/\s+/g, " ")
const says = (words: string | RegExp) => expect.poll(text).toMatch(words)
const stored = async () => {
  const all = { show: "all", search: "", amounts: "shown" } as const
  return (await behind.app.entries(all)).entries
}
const closed = () => expect.element(page.getByRole("dialog")).not.toBeInTheDocument()

describe("the real figure of an account", () => {
  it("is asked for in the words of what it is", async () => {
    await adjust("Main bank")
    await expect.element(bank).toBeVisible()
    await says("The app thinks ₹20,000.")
    await says("₹1,200, due today. Has this gone out?")
    await expect.element(amount).toBeVisible()
  })

  it("is counted for cash, and is what is owed for a card", async () => {
    await adjust("Cash", "Count it")
    await expect.element(sheet("How much cash do you have?")).toBeVisible()
    await says("The app thinks ₹500.")
  })

  it("is what somebody owes on a card", async () => {
    await adjust("Everyday card")
    await expect.element(sheet("What do you owe on Everyday card?")).toBeVisible()
    await says("The app thinks ₹3,500.")
    await figure("3600")
    await says("₹100 more owed than the app thought.")
    await press("Save amount")
    await closed()
    expect(await balance("Everyday card")).toBe(-3_600_00)
  })

  it("is stored with nothing else when only the figure is typed", async () => {
    await adjust("Main bank")
    await figure("19,900")
    await says("₹100 less than the app thought. Saving uses your figure.")
    await press("Save amount")
    await closed()
    expect(await balance("Main bank")).toBe(19_900_00)
    expect(message()).toBe("Main bank updated to ₹19,900")
    expect(await stored()).toHaveLength(0)
  })

  it("says so when both agree", async () => {
    await adjust("Main bank")
    await figure("20000")
    await says("They match.")
  })

  it("needs a figure", async () => {
    await adjust("Main bank")
    await press("Save amount")
    await says("Enter an amount, or 0.")
    await expect.element(amount).toHaveFocus()
    expect(asked()).toHaveLength(0)
  })

  it("can be taken back whole", async () => {
    await adjust("Main bank")
    await figure("18800")
    await isOpen("Electricity")
    await say("Electricity", "Yes")
    await press("Save amount")
    await closed()
    expect(await stored()).toHaveLength(1)
    const notice = useNotice.getState().notice
    if (notice?.kind !== "stored") throw new Error("nothing was stored")
    notice.onUndo?.()
    await expect.poll(() => balance("Main bank")).toBe(20_000_00)
    expect(await stored()).toHaveLength(0)
  })
})

describe("what the figure may not agree with", () => {
  it("has nothing chosen where the figure speaks against it, and has to be answered", async () => {
    await adjust("Main bank")
    await expect.element(row("Electricity").getByRole("radio", { name: "No" })).toBeChecked()
    await figure("18800")
    await isOpen("Electricity")
    await press("Save amount")
    await says("Say yes or no.")
    expect(asked()).toHaveLength(0)
    await say("Electricity", "Yes")
    await expect.poll(text).not.toContain("Say yes or no.")
    await says("They match.")
    await press("Save amount")
    await closed()
    expect(asked()).toHaveLength(1)
  })

  it("asks about the bill of a card on the account that pays it", async () => {
    await adjust("Main bank")
    await says("Everyday card bill₹3,500, due 8 Jan. Has this been paid?")
    await figure("16500")
    await isOpen("Electricity")
    await say("Everyday card bill", "Yes")
    await say("Electricity", "No")
    await press("Save amount")
    await closed()
    expect(await balance("Everyday card")).toBe(0)
    expect(await balance("Main bank")).toBe(16_500_00)
  })

  it("asks of the other account only when that was checked today", async () => {
    await putBehind({
      ...behindIt,
      balanceChecks: [
        ...behindIt.balanceChecks.slice(0, 2),
        checkRow("Cash", 2_100_00, { date: "2026-12-25" }),
      ],
      items: [
        itemRow("Cash for the week", {
          ...{ entryKind: "move", label: "move", toAccountId: idOf("Cash") },
          ...{ startsOn: "2026-12-25", amount: 2_000_00 },
        }),
      ],
    })
    await adjust("Main bank")
    await figure("18000")
    await isOpen("Everyday card bill")
    await say("Everyday card bill", "No")
    expect(text()).not.toContain("Was this before you checked?")
    await say("Cash for the week", "Yes")
    await says("Was this before you checked?Cash")
    await press("Save amount")
    await closed()
    expect(await balance("Cash")).toBe(4_100_00)
  })

  it("offers the cash that was taken out, and leaves it open", async () => {
    await putBehind({
      ...{ ...behindIt, items: [] },
      balanceChecks: [
        ...behindIt.balanceChecks.slice(0, 2),
        checkRow("Cash", -480_00, { date: start }),
      ],
    })
    await adjust("Main bank")
    await figure("19500")
    await says("Did you take out ₹500 in cash?")
    await says("₹500 less than the app thought.")
    // Yes to one amount is not yes to another one, however quickly it is saved.
    await say("Did you take out ₹500 in cash?", "Yes")
    await figure("19000")
    await press("Save amount")
    await says("Did you take out ₹1,000 in cash?")
    await says("Say yes or no.")
    expect(asked()).toHaveLength(0)
    await figure("19500")
    await says("Did you take out ₹500 in cash?")
    await say("Did you take out ₹500 in cash?", "Yes")
    await says("They match.")
    await press("Save amount")
    await closed()
    expect(await balance("Cash")).toBe(20_00)
    expect(await balance("Main bank")).toBe(19_500_00)
  })
})

describe("when it is not stored", () => {
  it("keeps the figure, says why and shows what is new", async () => {
    await adjust("Main bank")
    await figure("19900")
    await says("₹100 less")
    const paid = { itemId: idOf("Electricity"), date: "2026-12-25", result: "paid" } as const
    await behind.app.settle(paid)
    await press("Save amount")
    await says("Something has changed since this was opened. Look at it again.")
    await says("The app thinks ₹18,800.")
    expect(text()).not.toContain("Electricity")
    await expect.element(amount).toHaveValue("19900")
    await expect.element(button("Save amount")).toBeVisible()
  })

  it("stands still after a lost answer, and sends the very same once more", async () => {
    await adjust("Main bank")
    behind.server.on(moneyContracts.checkBalance, async (input) => {
      await behind.app.checkBalance(input)
      return refuse("unexpected", "Something broke.")
    })
    await figure("19900")
    await press("Save amount")
    await says("The last try may have worked. Try again to be sure.")
    await expect.element(button("Save amount")).not.toBeInTheDocument()
    expect(amount.query()?.closest("[inert]")).not.toBeNull()
    behind.server.on(moneyContracts.checkBalance, answer(behind.app.checkBalance))
    await press("Try again")
    await closed()
    expect(asked()).toHaveLength(2)
    expect(asked()[1]).toEqual(asked()[0])
    expect(message()).toBe("Main bank updated to ₹19,900")
    expect(await balance("Main bank")).toBe(19_900_00)
  })

  it("can be typed in again once an answer says that nothing was stored", async () => {
    await adjust("Main bank")
    behind.server.on(moneyContracts.checkBalance, () => refuse("unexpected", "Something broke."))
    await figure("19900")
    await press("Save amount")
    await expect.element(button("Try again")).toBeVisible()
    behind.server.on(moneyContracts.checkBalance, () => refuse("conflict", "Look at it again."))
    await press("Try again")
    await says("Look at it again.")
    await expect.element(button("Save amount")).toBeVisible()
    expect(amount.query()?.closest("[inert]")).toBeNull()
  })

  it("is told outside when the sheet was closed before the answer", async () => {
    await adjust("Main bank")
    let tell: (answer: Response) => void = () => undefined
    behind.server.on(
      moneyContracts.checkBalance,
      () =>
        new Promise((resolve) => {
          tell = resolve
        }),
    )
    await figure("19900")
    await press("Save amount")
    await expect.poll(asked).toHaveLength(1)
    await userEvent.keyboard("{Escape}")
    await closed()
    tell(refuse("unexpected", "Something broke."))
    await expect.poll(message).toBe("Something broke.")
    behind.server.on(moneyContracts.checkBalance, answer(behind.app.checkBalance))
    const notice = useNotice.getState().notice
    if (notice?.kind !== "refused") throw new Error("nothing was said")
    notice.onRetry?.()
    await expect.poll(() => balance("Main bank")).toBe(19_900_00)
    expect(asked()[1]).toEqual(asked()[0])
  })
})

describe("what is not known", () => {
  it("shows no figure while what is planned is on its way", async () => {
    behind.server.on(timelineContracts.home, () => new Promise(() => undefined))
    await adjust("Main bank")
    await says("Reading the list")
    expect(text()).not.toContain("₹")
  })

  it("says why there is none, and asks again", async () => {
    behind.server.on(timelineContracts.home, () => refuse("busy", "The app is busy."))
    await adjust("Main bank")
    await says("The app is busy.")
    behind.server.on(timelineContracts.home, answer(behind.app.home))
    await userEvent.click(bank.getByRole("button", { name: "Try again" }))
    await says("The app thinks ₹20,000.")
  })

  const unread = () => {
    behind.server.on(timelineContracts.home, () => refuse("busy", "The app is busy."))
  }
  const readAgain = async () => {
    behind.server.on(timelineContracts.home, answer(behind.app.home))
    await userEvent.click(bank.getByRole("button", { name: "Try again" }))
  }

  it("shows no older figure once it could not be read again", async () => {
    await adjust("Main bank")
    await says("The app thinks ₹20,000.")
    unread()
    await figure("19900")
    await press("Save amount")
    await closed()
    await press("Adjust")
    await says("The app is busy.")
    await expect.element(bank.getByRole("button", { name: "Try again" })).toBeVisible()
    expect(text()).not.toContain("The app thinks")
    await expect.element(button("Save amount")).not.toBeInTheDocument()
    await readAgain()
    await says("The app thinks ₹19,900.")
  })

  it("keeps what is typed while it cannot be read again", async () => {
    await adjust("Main bank")
    await figure("18800")
    await say("Electricity", "Yes")
    unread()
    await behind.client.invalidateQueries()
    await says("The app is busy.")
    await expect.element(amount).not.toBeInTheDocument()
    await readAgain()
    await expect.element(amount).toHaveValue("18800")
    await expect.element(row("Electricity").getByRole("radio", { name: "Yes" })).toBeChecked()
  })
})

it("gives no amount away while amounts are hidden, but shows what is typed", async () => {
  setPreferences({ hidden: true })
  await adjust("Main bank")
  await figure("18800")
  await isOpen("Electricity")
  expect(document.body.textContent).not.toMatch(/₹ ?\d/)
  await expect.element(amount).toHaveValue("18800")
  await say("Electricity", "No")
  await says("₹•••• more or less than the app thought.")
  await press("Save amount")
  await closed()
  expect(message()).toBe("Main bank updated to ₹••••")
})
