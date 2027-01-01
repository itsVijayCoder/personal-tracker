import { describe, expect, it } from "vitest"
import { page, userEvent } from "vitest/browser"
import { setPreferences } from "@/components/preferences/preferences"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  entryRow,
  idOf,
  typeOf,
} from "../../../../tests/fixtures/lists"
import {
  amountIs,
  balance,
  behind,
  button,
  category,
  effect,
  field,
  gone,
  message,
  pick,
  press,
  saved,
  screenForEach,
  start,
  type,
} from "../../../../tests/helpers/entry-screen"

const food = categoryOf("Food").id
const today = "2026-12-25"

describe("a refund", () => {
  screenForEach()

  it("asks what it was spent on, and goes back to the usual card", async () => {
    await start("in")
    await type("570")
    await pick("Refund")
    await expect.element(page.getByRole("radio", { name: "Income" })).toBeChecked()
    await expect.element(button("Into Everyday card")).toBeVisible()
    await expect.element(button("Pick a category")).toBeDisabled()
    await press("Food")
    await expect.element(button("Food")).toHaveAttribute("aria-pressed", "true")
    await press("Save ₹570")
    await gone()
    expect(message()).toBe("₹570 added to Everyday card")
    expect(saved()).toMatchObject([{ kind: "back", categoryId: food }])
    expect(await balance("Everyday card")).toBe(-1_231_00)
  })

  it("is income again when a source of income is picked", async () => {
    await start("in")
    await type("570")
    await pick("Refund")
    await press("Food")
    await pick("Salary")
    await expect.element(category("Salary")).toBeChecked()
    await expect.element(button("Into Main bank")).toBeVisible()
    await press("Save ₹570")
    await gone()
    expect(saved()).toMatchObject([{ kind: "in", categoryId: categoryOf("Salary").id }])
  })
})

describe("adding again", () => {
  screenForEach({
    transactions: [
      entryRow("Tea", { note: "Tea", amount: 30_00, categoryId: food, accountId: idOf("Cash") }),
      entryRow("Food", { amount: 220_00, categoryId: food }),
    ],
  })

  it("fills in everything, and takes two taps", async () => {
    await start()
    await press("Tea ₹30")
    await amountIs("₹30")
    await expect.element(field("Note")).toHaveValue("Tea")
    await expect.element(category("Food")).toBeChecked()
    await press("Save ₹30")
    await gone()
    expect(saved()).toMatchObject([{ amount: 30_00, accountId: idOf("Cash"), date: today }])
  })

  it("makes room for the smaller categories, and names one without a note", async () => {
    await start()
    await expect.element(button("Food ₹220")).toBeVisible()
    await pick("Food")
    await expect.element(button("Food ₹220")).not.toBeInTheDocument()
    await expect.element(button("Lunch")).toBeVisible()
  })

  it("gives no amount away while they are hidden", async () => {
    setPreferences({ hidden: true })
    await start()
    await press("Tea")
    await amountIs("₹••••hidden")
    await expect.element(button("Save entry")).toBeEnabled()
  })
})

describe("a word that was corrected", () => {
  screenForEach()

  it("is known the next time", async () => {
    await start()
    await type("120")
    await userEvent.fill(field("Note"), "Tiffin")
    await pick("Food")
    await press("Lunch")
    await press("Save ₹120")
    await gone()
    const [first] = saved()
    if (first === undefined) throw new Error("nothing was saved")
    // Lunch was wrong, and is changed to Food.
    await behind.app.saveEntry({ ...first, version: 1, categoryId: food })
    await behind.client.invalidateQueries()
    await start()
    await userEvent.fill(field("Note"), "tiffin")
    await expect.element(category("Food")).toBeChecked()
    await expect.element(button("Lunch")).toHaveAttribute("aria-pressed", "false")
  })
})

describe("an account that was checked today", () => {
  const cash = { typeId: typeOf("Cash").id, position: 2 }
  screenForEach({
    accounts: [accountRow("Main bank"), cardRow("Everyday card"), accountRow("Cash", cash)],
    balanceChecks: [
      checkRow("Main bank", 31_221_00, { date: today }),
      checkRow("Everyday card", -1_801_00),
      checkRow("Cash", 500_00, { date: today }),
    ],
  })
  const questions = page.getByRole("radiogroup", { name: "Was this before you checked?" })
  const answer = (about: number, said: "Yes" | "No") =>
    questions.nth(about).getByRole("radio", { name: said })

  it("is asked about on that day only, and starts at No", async () => {
    await start()
    await type("100")
    await pick("Food")
    await expect.element(questions).not.toBeInTheDocument()
    await press(/^Paid with/)
    await press(/^Cash/)
    await expect.element(questions).toHaveAccessibleDescription("Cash")
    await expect.element(answer(0, "No")).toBeChecked()
    await expect.element(effect()).toHaveTextContent("Safe to spend: ₹19,820.")
    await userEvent.click(answer(0, "Yes"))
    await expect.element(effect()).toHaveTextContent("Safe to spend stays the same.")
    await press("Save ₹100")
    await gone()
    expect(await balance("Cash")).toBe(500_00)
  })

  it("is asked about where the account was checked on another device since", async () => {
    await start()
    await type("100")
    await pick("Food")
    await press(/^Paid with/)
    await press(/^Cash/)
    await expect.element(answer(0, "No")).toBeChecked()
    behind.app.clock.now += 1_000
    await behind.app.checkBalance({
      ...{ id: idOf("elsewhere"), accountId: idOf("Cash"), date: today, amount: 400_00, rows: [] },
      ...{ expected: 500_00, missedWithdrawal: null },
    })
    behind.app.clock.now += 1_000
    await press("Save ₹100")
    await expect
      .element(page.getByRole("alert").first())
      .toHaveTextContent("Cash was checked in the meantime. Say whether this was before that.")
    await userEvent.click(answer(0, "Yes"))
    await press("Save ₹100")
    await gone()
    expect(await balance("Cash")).toBe(400_00)
  })

  it("is asked about for each side of a transfer", async () => {
    await start("move")
    await type("100")
    await press("Take out cash")
    await expect.element(questions.nth(0)).toHaveAccessibleDescription("Main bank")
    await expect.element(questions.nth(1)).toHaveAccessibleDescription("Cash")
    await expect.element(answer(0, "No")).toBeChecked()
    await userEvent.click(answer(1, "Yes"))
    await press("Save ₹100")
    await gone()
    expect(await balance("Main bank")).toBe(31_121_00)
    expect(await balance("Cash")).toBe(500_00)
  })
})
