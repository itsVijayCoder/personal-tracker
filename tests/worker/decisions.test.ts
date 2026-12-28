import { beforeEach, describe, expect, it } from "vitest"
import { findCards } from "../../src/modules/decisions/domain"
import type { StatementInput } from "../../src/modules/money/domain"
import { waitKey } from "../../src/modules/timeline/domain"
import { addDays } from "../../src/shared/date"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  startCategories,
  startTypes,
} from "../fixtures/lists"
import type { MoneyApp } from "../memory/money-app"
import type { Start } from "../memory/world"
import { moneyWorlds, refusal } from "./money-worlds"

/*
 * Christmas Day 2026. The salary of today has not come, and the everyday card has a bill of ₹3,000
 * since the 20th, which nobody has compared with the statement.
 */
const card = idOf("Everyday card")
const salary = itemRow("Salary", {
  ...{ entryKind: "in", label: "income", isMainIncome: true, amount: 80_000_00 },
  ...{ rule: { repeats: "month", every: 1, day: 25 }, startsOn: "2026-12-25" },
  categoryId: categoryOf("Salary").id,
})
const start: Start = {
  accountTypes: startTypes,
  accounts: [accountRow("Main bank"), cardRow("Everyday card", { position: 1 })],
  balanceChecks: [
    checkRow("Main bank", 20_000_00),
    checkRow("Everyday card", 0, { date: "2026-12-01" }),
  ],
  categories: startCategories,
  items: [salary],
  transactions: [
    entryRow("Shoes", { accountId: card, amount: 2_500_00, date: "2026-12-10" }),
    entryRow("Lamp", { accountId: card, amount: 500_00, date: "2026-12-18", note: "Lamp" }),
  ],
}
const late = "income:"
const ready = "statement:"

describe.each(moneyWorlds)("the cards of Home, in %s", (_, open) => {
  let app: MoneyApp
  beforeEach(async () => {
    app = await open(start)
  })
  const cards = async () => findCards(await app.home(), String)
  const kinds = async () => (await cards()).map(({ key }) => key.split(":", 1)[0])
  const keyOf = async (kind: string) =>
    (await cards()).find(({ key }) => key.startsWith(kind))?.key ?? ""

  it("stay away until the day that somebody said, and come back when that is undone", async () => {
    expect(await kinds()).toEqual(["income", "statement"])
    const { changeId } = await app.putOff({ key: await keyOf(late), until: "2026-12-26" })
    expect(await kinds()).toEqual(["statement"])
    await app.undo({ changeId })
    expect(await kinds()).toEqual(["income", "statement"])

    await app.putOff({ key: await keyOf(late), until: "2026-12-26" })
    app.clock.today = "2026-12-26"
    expect(await kinds()).toEqual(["income", "statement"])
    // The same card again, in the same row.
    await app.putOff({ key: await keyOf(late), until: "2026-12-27" })
    expect(await kinds()).toEqual(["statement"])
    expect(await app.rows("decisions")).toMatchObject([{ version: 2, quietUntil: "2026-12-27" }])
  })

  it("take no answer for a day that has come, or for longer than a year", async () => {
    const key = await keyOf(late)
    const no = "This is not a day to wait for."
    expect(await refusal(app.putOff({ key, until: "2026-12-25" }))).toBe(no)
    expect(await refusal(app.putOff({ key, until: addDays("2026-12-25", 367) }))).toBe(no)
    await app.putOff({ key, until: "2026-12-26" })
    const before = await app.revision()
    expect(await app.putOff({ key, until: "2026-12-26" })).toEqual({ changeId: null })
    expect(await app.revision()).toBe(before)
  })

  it("go once a bill is confirmed, or its real amount is entered, without what came late", async () => {
    const bill = { cardId: card, statementDate: "2026-12-20" } as const
    const { charges } = await app.lateCharges(bill)
    expect(charges).toEqual([
      { id: expect.any(String) as string, date: "2026-12-18", title: "Lamp", amount: 500_00 },
    ])
    const { changeId } = await app.confirmStatement({
      ...{ accountId: card, statementDate: bill.statementDate },
      ...{ amount: 2_500_00, nextBill: charges.map(({ id }) => id) },
    })
    expect(await kinds()).toEqual(["income"])
    await app.undo({ changeId })
    expect(await kinds()).toEqual(["income", "statement"])
    const [, found] = await cards()
    if (found === undefined || !("does" in found.yes)) throw new Error("no card to confirm")
    expect(found.yes.does.input).toEqual({
      ...{ accountId: card, statementDate: bill.statementDate },
      ...{ amount: 3_000_00, nextBill: [], onlyFirst: true },
    })
    await app.confirmStatement({
      ...{ accountId: card, statementDate: bill.statementDate },
      ...{ amount: 3_000_00, nextBill: [] },
    })
    expect(await keyOf(ready)).toBe("")
  })

  it("take the place of no statement that somebody entered in the meantime", async () => {
    const bill = { accountId: card, statementDate: "2026-12-20" } as const
    const [, old] = await cards()
    if (old === undefined || !("does" in old.yes)) throw new Error("no card to confirm")
    const matches = old.yes.does.input as StatementInput
    const { charges } = await app.lateCharges({ cardId: card, statementDate: bill.statementDate })
    const real = { ...bill, amount: 2_500_00, nextBill: charges.map(({ id }) => id) }
    await app.confirmStatement({ ...real, onlyFirst: true })
    const stored = async () => [
      await app.rows("cardStatements"),
      await app.rows("balanceChecks"),
      await app.rows("transactions"),
    ]
    const before = await stored()

    // Another device still shows the card.
    const already = "This bill was compared with its statement already. Nothing was changed."
    expect(await refusal(app.confirmStatement(matches))).toBe(already)
    expect(await stored()).toEqual(before)
    // The same answer once more, as when the first one was lost.
    expect(await app.confirmStatement({ ...real, onlyFirst: true })).toMatchObject({
      changeId: null,
    })
    expect(await stored()).toEqual(before)
    // Whoever enters a statement again means it.
    await app.confirmStatement({ ...bill, amount: 3_000_00, nextBill: [] })
    expect(await app.rows("cardStatements")).toMatchObject([{ amount: 3_000_00 }])
  })

  it("know since when a bill waits that somebody said has not gone out", async () => {
    app.clock.today = "2027-01-10"
    app.clock.now += 16 * 86_400_000
    await app.assumeBills()
    await app.reopenBill({ cardId: card, statementDate: "2026-12-20" })
    const { snapshot } = await app.home()
    expect(snapshot.waitsSince).toEqual({ [waitKey(card, "2026-12-20")]: "2027-01-10" })
    app.clock.today = "2027-01-12"
    expect(await kinds()).not.toContain("waits")
    app.clock.today = "2027-01-13"
    expect(await kinds()).toContain("waits")
  })

  it("show a card that is closed no bill", async () => {
    app = await open({
      ...start,
      accounts: [
        accountRow("Main bank"),
        cardRow("Everyday card", { position: 1, closedAt: Date.UTC(2026, 11, 22) }),
      ],
    })
    expect(await kinds()).toEqual(["income"])
    expect((await app.home()).snapshot.accounts.map(({ closed }) => closed)).toEqual([false, true])
  })
})
