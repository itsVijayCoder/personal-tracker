import { beforeEach, describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { useNotice } from "@/client/stores/notice"
import { moneyContracts } from "@/modules/money/domain"
import { ahead } from "@/modules/timeline/domain"
import { accountRow, cardRow, checkRow, idOf } from "../../../../tests/fixtures/lists"
import {
  behind,
  button,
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
import { accessContracts, type MoneyStep } from "../domain"
import { askState, useGate } from "./gate"
import { SetUpScreen } from "./set-up-screen"

/* Christmas Day 2026. The codes were saved, and nothing about money is known. */

const nothing = { accounts: [], balanceChecks: [] }
screenForEach(nothing)

const heading = (name: string) => page.getByRole("heading", { name, level: 1 })
const settings = async () => (await behind.app.rows("settings"))[0]
const comesTo = (step: number, title: string) =>
  Promise.all([
    expect.element(heading(title)).toBeVisible(),
    expect.element(page.getByText(`Step ${String(step)} of 7`)).toBeVisible(),
  ])

/** The app on a device that was just unlocked. */
const start = async () => {
  behind.server.on(accessContracts.state, async () => {
    const { setUpNext = "accounts", trackingSince = null } = (await settings()) ?? {}
    return { is: "unlocked" as const, missing: trackingSince === null ? setUpNext : null }
  })
  open(<SetUpScreen />)
  await askState(behind.client)
}
/** Goes on from where somebody had come to, with a bank and a card. */
const startAt = async (setUpNext: MoneyStep) => {
  await putBehind({
    accounts: [accountRow("Main bank"), cardRow("Everyday card", { position: 1 })],
    balanceChecks: [checkRow("Main bank", 60_000_00), checkRow("Everyday card", -5_000_00)],
  })
  await behind.app.finishMoneyStep({ step: "accounts" })
  if (setUpNext !== "income") {
    await behind.app.finishMoneyStep({ step: "income", cushion: 10_000_00 })
  }
  if (setUpNext === "bills") {
    await behind.app.finishMoneyStep({ step: "usual", payAccountId: idOf("Main bank") })
  }
  await start()
}

beforeEach(() => {
  useGate.setState({ access: { is: "unlocked", missing: "accounts" } })
})

describe("the shortest way", () => {
  it("takes one figure, and leaves a sensible Home", async () => {
    await start()
    await comesTo(4, "Your bank account")
    await expect
      .element(page.getByText("No need to add what you already spent today.", { exact: false }))
      .toBeVisible()
    await expect.element(field("Name")).toHaveValue("Bank account")
    await userEvent.fill(field("In it now"), "60000")
    await press("Continue")
    await comesTo(4, "Anything else?")
    await press("Continue")
    await comesTo(5, "Cushion and payday")
    await expect.element(field("Cushion")).toHaveValue("10,000")
    await press("Continue")
    await comesTo(6, "What do you pay with most?")
    await expect.element(page.getByRole("radio", { name: /^Bank account/ })).toBeChecked()
    await press("Continue")
    await comesTo(7, "Bills and subscriptions")
    await press("Finish")
    await expect.poll(settings).toMatchObject({ trackingSince: "2026-12-25" })
    expect(ahead((await behind.app.home()).snapshot).safe.amount).toBe(50_000_00)
  })
})

describe("the accounts", () => {
  it("do not go on without a figure", async () => {
    await start()
    await press("Continue")
    await expect.element(page.getByText(/^Enter an amount/)).toBeVisible()
    expect(await behind.app.rows("accounts")).toEqual([])
  })

  it("ask a card for the bill that is out already", async () => {
    await start()
    await userEvent.fill(field("In it now"), "60000")
    await press("Continue")
    await press(/^Credit card/)
    await expect.element(sheet("New account or card")).toBeVisible()
    await expect.element(page.getByRole("radio", { name: "Credit card" })).toBeChecked()
    await userEvent.fill(field("Name"), "Everyday card")
    await userEvent.fill(field("Owed now"), "5000")
    await userEvent.fill(field("Bill closes on day"), "20")
    await userEvent.fill(field("Paid on day"), "8")
    await userEvent.fill(field("On the bill that is out"), "3000")
    await press("Add credit card")
    await gone("New account or card")
    await expect.element(button(/^Everyday card/)).toBeVisible()
    await expect
      .poll(() => behind.app.rows("cardStatements"))
      .toMatchObject([{ statementDate: "2026-12-20", amount: 3_000_00, confirmed: true }])
  })

  it("offer cash until there is some, under its own name", async () => {
    await start()
    await userEvent.fill(field("In it now"), "60000")
    await press("Continue")
    await press("Cash in hand")
    await expect.element(field("Name").last()).toHaveValue("Cash")
    await userEvent.fill(field("In it now"), "500")
    await press("Add cash")
    await gone("New account or card")
    await expect.element(button(/^Cash/)).toBeVisible()
    expect(button("Cash in hand").elements()).toEqual([])
  })

  it("are stored before the step is, however fast somebody goes on", async () => {
    const { promise, resolve } = Promise.withResolvers<undefined>()
    await start()
    const { saveAccount } = behind.app
    behind.server.on(moneyContracts.saveAccount, async (input) => {
      await promise
      return saveAccount(input)
    })
    await userEvent.fill(field("In it now"), "60000")
    await press("Continue")
    await comesTo(4, "Anything else?")
    await press("Continue")
    await expect.element(button("Continue")).toBeDisabled()
    expect(behind.server.asked(accessContracts.finishMoneyStep)).toEqual([])
    resolve(undefined)
    await comesTo(5, "Cushion and payday")
  })
})

describe("on another device", () => {
  it("goes on with the step after the one that was done", async () => {
    await startAt("income")
    await comesTo(5, "Cushion and payday")
  })

  it("is led on by what the server says, not by what it shows", async () => {
    await startAt("income")
    await comesTo(5, "Cushion and payday")
    await expect.element(field("Cushion")).toHaveValue("10,000")
    // Meanwhile somebody finished these two on the phone.
    await behind.app.finishMoneyStep({ step: "income", cushion: 5_000_00 })
    await behind.app.finishMoneyStep({ step: "usual", payAccountId: idOf("Everyday card") })
    await press("Continue")
    await comesTo(7, "Bills and subscriptions")
    expect(await settings()).toMatchObject({ cushion: 5_000_00 })
    await expect
      .poll(message)
      .toBe("This step was done before, and what was chosen then stays as it was.")
  })
})

describe("cushion and payday", () => {
  it("keeps another cushion, also none", async () => {
    await startAt("income")
    await userEvent.fill(field("Cushion"), "lots")
    await press("Continue")
    await expect.element(page.getByText("Enter an amount, or 0.")).toBeVisible()
    await userEvent.fill(field("Cushion"), "0")
    await press("Continue")
    await comesTo(6, "What do you pay with most?")
    expect(await settings()).toMatchObject({ cushion: 0 })
  })

  it("adds the salary, which has its name already and is the main income", async () => {
    await startAt("income")
    await press(/^Add your salary/)
    await expect.element(sheet("New income")).toBeVisible()
    await expect.element(field("Name")).toHaveValue("Salary")
    await userEvent.fill(field("Amount"), "80000")
    await press("Add income")
    await gone("New income")
    await expect.element(button(/Salary/).first()).toBeVisible()
    await expect.element(button("Add another income")).toBeVisible()
    await expect.element(button(/^Add your salary/)).not.toBeInTheDocument()
    await expect
      .poll(() => behind.app.rows("items"))
      .toMatchObject([{ name: "Salary", amount: 80_000_00, isMainIncome: true }])
  })
})

it("starts the Add screen with what is paid with most", async () => {
  await startAt("usual")
  await userEvent.click(page.getByRole("radio", { name: /^Everyday card/ }))
  await press("Continue")
  await comesTo(7, "Bills and subscriptions")
  expect(await behind.app.lists()).toMatchObject({ payAccountId: idOf("Everyday card") })
})

it("adds a bill and a subscription in two lists", async () => {
  await startAt("bills")
  await press(/^Add a bill/)
  await userEvent.fill(field("Name"), "Rent")
  await userEvent.fill(field("Amount"), "22000")
  await press("Add bill")
  await gone("New bill")
  await expect.element(button(/Rent.*22,000/)).toBeVisible()
  await press(/^Add a subscription/)
  await expect.element(sheet("New subscription")).toBeVisible()
})

it("says why a step was not stored, and can be tried again", async () => {
  await startAt("bills")
  behind.server.on(accessContracts.finishMoneyStep, () =>
    refuse("busy", "Could not save just now."),
  )
  await press("Finish")
  await expect.element(page.getByText("Could not save just now.")).toBeVisible()
  await expect.element(button("Finish")).toBeEnabled()
  // It is said once, by the step.
  expect(message()).toBeUndefined()
  behind.server.on(accessContracts.finishMoneyStep, behind.app.finishMoneyStep)
  await press("Finish")
  await expect.poll(settings).toMatchObject({ trackingSince: "2026-12-25" })
  expect(useNotice.getState().notice).toBeNull()
})
