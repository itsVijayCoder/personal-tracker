import { beforeEach, describe, expect, it } from "vitest"
import type { MoneyStepInput } from "../../src/modules/access/domain"
import type { AccountInput } from "../../src/modules/money/domain"
import { ahead, isKnown } from "../../src/modules/timeline/domain"
import { newId } from "../../src/shared/id"
import { idOf, itemRow, startCategories, startTypes, typeOf } from "../fixtures/lists"
import type { MoneyApp } from "../memory/money-app"
import { moneyWorlds, refusal } from "./money-worlds"

/* Christmas Day 2026, right after the codes were saved: there are types and categories only. */

const today = "2026-12-25"
const taken = { changeId: null, isTaken: true }
const account = (
  name: string,
  type: string,
  opening: number,
  details: AccountInput["details"] = {},
): AccountInput => ({
  ...{ id: newId(), version: 0, name, colour: "ink", opening, details },
  ...{ typeId: typeOf(type).id, behaviour: typeOf(type).behaviour },
})

describe.each(moneyWorlds)("setting up money, in %s", (_, open) => {
  let app: MoneyApp
  beforeEach(async () => {
    app = await open({ accountTypes: startTypes, categories: startCategories })
  })
  const settings = async () => (await app.rows("settings"))[0]
  const finish = async (...steps: MoneyStepInput[]) => {
    for (const step of steps) await app.finishMoneyStep(step)
  }
  const bank = account("Bank account", "Bank account", 60_000_00)
  const usual = (payAccountId: string) => ({ step: "usual", payAccountId }) as const

  it("needs one figure, and Home says something sensible", async () => {
    await app.saveAccount(bank)
    await finish({ step: "accounts" }, { step: "income", cushion: 10_000_00 }, usual(bank.id), {
      step: "bills",
    })
    expect(await settings()).toMatchObject({
      ...{ cushion: 10_000_00, payAccountId: bank.id, trackingSince: today },
    })

    const { snapshot } = await app.home()
    expect(isKnown(snapshot)).toBe(true)
    const { safe, sky, days } = ahead(snapshot)
    // Without a payday it covers the next 30 days.
    expect(safe).toMatchObject({ raw: 50_000_00, window: { covers: "no-payday", days: 30 } })
    expect(sky).toBe(0)
    expect(days.at(-1)?.balance).toBe(60_000_00)
  })

  it("does not go on without an account to spend from", async () => {
    const first = "Add the account you spend from first."
    expect(await refusal(app.finishMoneyStep({ step: "accounts" }))).toBe(first)
    await app.saveAccount(account("Fixed deposit", "Savings", 1_00_000_00))
    await app.saveAccount(account("Joint account", "Bank account", 5_000_00, { counts: false }))
    expect(await refusal(app.finishMoneyStep({ step: "accounts" }))).toBe(first)
    expect(await settings()).toMatchObject({ setUpNext: "accounts", trackingSince: null })
  })

  it("takes the steps in their order, and one that is done never leads back", async () => {
    await app.saveAccount(bank)
    const income = { step: "income", cushion: 5_000_00 } as const
    const early = "The steps before this one come first."
    expect(await refusal(app.finishMoneyStep(income))).toBe(early)
    expect(await refusal(app.finishMoneyStep({ step: "bills" }))).toBe(early)

    await finish({ step: "accounts" }, income)
    expect(await settings()).toMatchObject({ cushion: 5_000_00, setUpNext: "usual" })
    // As when the answer was lost.
    const revision = await app.revision()
    expect(await app.finishMoneyStep({ step: "accounts" })).toEqual(taken)
    expect(await app.finishMoneyStep(income)).toEqual(taken)
    expect(await app.revision()).toBe(revision)
  })

  it("keeps the first answer to a step, whatever an old screen still sends", async () => {
    await app.saveAccount(bank)
    const cash = account("Cash", "Cash", 500_00)
    await app.saveAccount(cash)
    const income = { step: "income", cushion: 5_000_00 } as const
    await finish({ step: "accounts" }, income)
    const other = { step: "income", cushion: 10_000_00 } as const
    expect(await app.finishMoneyStep(other)).toEqual({ ...taken, isTaken: false })
    expect(await settings()).toMatchObject({ cushion: 5_000_00, setUpNext: "usual" })
    await finish(usual(cash.id))
    expect(await app.finishMoneyStep(usual(bank.id))).toEqual({ ...taken, isTaken: false })
    expect(await settings()).toMatchObject({ payAccountId: cash.id, setUpNext: "bills" })
  })

  it("keeps the day it was finished", async () => {
    await app.saveAccount(bank)
    await finish({ step: "accounts" }, { step: "income", cushion: 0 }, usual(bank.id), {
      step: "bills",
    })
    app.clock.today = "2026-12-26"
    await finish({ step: "bills" }, { step: "income", cushion: 1_000_00 })
    expect(await settings()).toMatchObject({ cushion: 0, trackingSince: today })
  })

  it("lets a card be what is paid with most, and it stays that", async () => {
    await app.saveAccount(bank)
    const terms = { statementDay: 20, dueDay: 8, paidFromId: bank.id, billed: 3_000_00 }
    const card = account("Everyday card", "Credit card", 5_000_00, terms)
    await app.saveAccount(card)
    await finish({ step: "accounts" }, { step: "income", cushion: 0 }, usual(card.id))
    expect(await app.lists()).toMatchObject({ payAccountId: card.id, incomeAccountId: bank.id })

    await app.saveAccount(account("Cash", "Cash", 500_00))
    expect(await app.lists()).toMatchObject({ payAccountId: card.id })
  })

  it("does not take a loan, a deposit or something unknown for that", async () => {
    await app.saveAccount(bank)
    const loan = account("Bike loan", "Loan", 50_000_00, {
      ...{ rateBps: 1200, payment: 2_000_00, paymentDay: 5, paidFromId: bank.id },
    })
    const deposit = account("Fixed deposit", "Savings", 1_00_000_00)
    await app.saveAccount(loan)
    await app.saveAccount(deposit)
    await finish({ step: "accounts" }, { step: "income", cushion: 0 })
    for (const wrong of [loan.id, deposit.id, idOf("Nobody")]) {
      expect(await refusal(app.finishMoneyStep(usual(wrong)))).toBe(
        "Choose an account or a card that you pay with.",
      )
    }
  })

  it("counts the bill of a card that is out already, and leaves the cushion", async () => {
    await app.saveAccount(bank)
    const terms = { statementDay: 20, dueDay: 8, paidFromId: bank.id, billed: 3_000_00 }
    await app.saveAccount(account("Everyday card", "Credit card", 5_000_00, terms))
    await finish({ step: "accounts" }, { step: "income", cushion: 20_000_00 })
    const { safe } = ahead((await app.home()).snapshot)
    // Everything owed is kept back, billed or not.
    expect(safe.raw).toBe(60_000_00 - 5_000_00 - 20_000_00)
  })

  it("lasts until the salary that was added", async () => {
    await app.saveAccount(bank)
    await finish({ step: "accounts" }, { step: "income", cushion: 0 })
    const { name, amount, rule } = itemRow("Salary", {
      ...{ amount: 80_000_00, rule: { repeats: "month", every: 1, day: 1 } },
    })
    await app.saveItem({
      ...{ id: newId(), version: 0, entryKind: "in", label: "income", name, amount, rule },
      ...{ accountId: bank.id, toAccountId: null, startsOn: "2027-01-01", isMainIncome: true },
      categoryId: startCategories.find((one) => one.name === "Salary")?.id ?? null,
      ...{ trialEnds: null, tracksUse: false, cancelUrl: null },
    })
    const { safe } = ahead((await app.home()).snapshot)
    expect(safe).toMatchObject({
      raw: 60_000_00,
      window: { covers: "until-payday", to: "2026-12-31" },
    })
  })
})
