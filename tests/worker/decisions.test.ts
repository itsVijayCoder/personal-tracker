import { beforeEach, describe, expect, it } from "vitest"
import { findCards } from "../../src/modules/decisions/domain"
import type { StatementInput } from "../../src/modules/money/domain"
import { waitKey } from "../../src/modules/timeline/domain"
import { addDays, type DateKey, daysBetween } from "../../src/shared/date"
import { newId } from "../../src/shared/id"
import { runJob } from "../card-bills/play"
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
import { checkFor } from "../helpers/check-balance"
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
const planned = (startsOn: DateKey) =>
  itemRow("Part of the bill", {
    ...{ entryKind: "move", label: "move", toAccountId: card, amount: 1_000_00 },
    ...{ startsOn, rule: { repeats: "once" }, categoryId: null },
  })
const late = "income:"
const ready = "statement:"

describe.each(moneyWorlds)("the cards of Home, in %s", (_, open) => {
  let app: MoneyApp
  beforeEach(async () => {
    app = await open(start)
  })
  const wakeUp = async (day: DateKey) => {
    app.clock.now += daysBetween(app.clock.today, day) * 86_400_000
    app.clock.today = day
    await runJob(app)
  }
  const cards = async () => findCards(await app.home(), String)
  const kinds = async () => (await cards()).map(({ key }) => key.split(":", 1)[0])
  const opens = async () => {
    const yes = (await cards()).find(({ key }) => key.startsWith("waits:"))?.yes
    return yes !== undefined && "opens" in yes ? yes.opens : undefined
  }
  const keyOf = async (kind: string) =>
    (await cards()).find(({ key }) => key.startsWith(kind))?.key ?? ""

  it("stay away until the day that somebody said, and come back when that is undone", async () => {
    expect(await kinds()).toEqual(["income", "statement"])
    const { changeId } = await app.putOff({
      cards: [{ key: await keyOf(late), until: "2026-12-26", amount: null }],
    })
    expect(await kinds()).toEqual(["statement"])
    await app.undo({ changeId })
    expect(await kinds()).toEqual(["income", "statement"])

    await app.putOff({ cards: [{ key: await keyOf(late), until: "2026-12-26", amount: null }] })
    app.clock.today = "2026-12-26"
    expect(await kinds()).toEqual(["income", "statement"])
    // The same card again, in the same row.
    await app.putOff({ cards: [{ key: await keyOf(late), until: "2026-12-27", amount: null }] })
    expect(await kinds()).toEqual(["statement"])
    expect(await app.rows("decisions")).toMatchObject([{ version: 2, quietUntil: "2026-12-27" }])
  })

  it("take no answer for a day that has come, or for longer than a year", async () => {
    const key = await keyOf(late)
    const no = "This is not a day to wait for."
    expect(await refusal(app.putOff({ cards: [{ key, until: "2026-12-25", amount: null }] }))).toBe(
      no,
    )
    expect(
      await refusal(
        app.putOff({ cards: [{ key, until: addDays("2026-12-25", 367), amount: null }] }),
      ),
    ).toBe(no)
    await app.putOff({ cards: [{ key, until: "2026-12-26", amount: null }] })
    const before = await app.revision()
    expect(await app.putOff({ cards: [{ key, until: "2026-12-26", amount: null }] })).toEqual({
      changeId: null,
    })
    expect(await app.revision()).toBe(before)
  })

  it("keep what was missing when somebody said Got it, and ask again once that has grown", async () => {
    // Payday is on the 5th. What is planned leaves ₹4,000 of a cushion of ₹10,000.
    const rent = itemRow("Rent", { amount: 16_000_00, startsOn: "2027-01-02" })
    const payday = { ...salary, startsOn: "2027-01-05" as const }
    const pay = { ...payday, rule: { repeats: "month", every: 1, day: 5 } as const }
    app = await open({
      ...start,
      ...{ accounts: [accountRow("Main bank")], transactions: [], items: [pay, rent] },
      balanceChecks: [checkRow("Main bank", 20_000_00)],
    })
    expect(await kinds()).toEqual(["cushion"])
    const no = (await cards())[0]?.no
    if (no === undefined || !("does" in no)) throw new Error("nothing to put off")
    const said = no.does.input as Parameters<typeof app.putOff>[0]
    expect(said.cards).toEqual([
      { key: "cushion:2027-01-05", until: "2027-01-05", amount: 6_000_00 },
    ])
    const { changeId } = await app.putOff(said)
    expect(await app.rows("decisions")).toMatchObject([{ amount: 6_000_00 }])
    expect(await app.putOff(said)).toEqual({ changeId: null })
    expect(await kinds()).toEqual([])

    const spend = async (amount: number) => {
      app.clock.now += 1_000
      await app.saveEntry({
        ...{ id: newId(), version: 0, kind: "out", accountId: idOf("Main bank"), amount },
        ...{ toAccountId: null, date: "2026-12-25", note: "", beforeCheck: false },
        ...{ toBeforeCheck: false, categoryId: categoryOf("Food").id },
      })
    }
    await spend(999_00)
    expect(await kinds()).toEqual([])
    await spend(1_00)
    expect(await kinds()).toEqual(["cushion"])
    await app.undo({ changeId })
    expect(await kinds()).toEqual(["cushion"])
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

  it("ask at once about a payment that the app waits with, but not twice on one day", async () => {
    const part = planned("2027-01-10")
    app = await open({ ...start, items: [part] })
    // By then the whole bill was taken as paid, so nobody knows what the payment was for.
    await wakeUp("2027-01-09")
    await wakeUp("2027-01-11")
    expect((await app.snapshot()).waitsSince).toEqual({ [waitKey(part.id, "2027-01-10")]: null })
    // It went out on its day, as far as anybody knows. One of today would come after the bill.
    expect(await opens()).toMatchObject({ due: "2027-01-10", date: "2027-01-10" })

    const payment = {
      ...{ id: newId(), kind: "move" as const, accountId: idOf("Main bank"), toAccountId: card },
      ...{ amount: 1_000_00, note: "", categoryId: null, date: "2027-01-11" as const },
      ...{ beforeCheck: false, toBeforeCheck: false },
    }
    const settle = { itemId: part.id, date: "2027-01-10" as const }
    await app.settle({
      ...settle,
      result: "paid",
      entry: { ...payment, version: 0, paysBill: null },
    })
    expect(await kinds()).not.toContain("waits")
    // It has not gone out yet after all, which is an answer too.
    await app.removeEntry({ id: payment.id, version: 1, bill: "reopened" })
    expect((await app.snapshot()).waitsSince).toMatchObject({
      [waitKey(part.id, "2027-01-10")]: "2027-01-11",
    })
    expect(await kinds()).not.toContain("waits")
    await wakeUp("2027-01-14")
    // Somebody looked on the 11th, and it was still there.
    expect(await opens()).toMatchObject({ due: "2027-01-10", date: "2027-01-14" })
  })

  it("fill in today once somebody saw that such a payment had not gone out", async () => {
    const bankCheck = { accountId: idOf("Main bank"), amount: 17_000_00 }
    const seen = {
      "Not yet": async () => {
        const card = (await cards()).find(({ key }) => key.startsWith("waits:"))
        if (card === undefined || !("does" in card.no)) throw new Error("nothing to put off")
        await app.putOff(card.no.does.input as Parameters<typeof app.putOff>[0])
      },
      "a look at the bank": async () => {
        await app.checkBalance(checkFor(await app.snapshot(), bankCheck))
      },
    }
    for (const [what, see] of Object.entries(seen)) {
      app = await open({ ...start, items: [planned("2027-01-10")] })
      await wakeUp("2027-01-09")
      await wakeUp("2027-01-11")
      expect([what, await opens()]).toMatchObject([what, { date: "2027-01-10" }])
      await see()
      await wakeUp("2027-01-14")
      expect([what, await opens()]).toMatchObject([what, { date: "2027-01-14" }])
    }
  })

  it("fill in today for a payment of more than a year ago, as what was said by then is not kept", async () => {
    app = await open({ ...start, items: [planned("2027-01-10")] })
    await wakeUp("2027-01-11")
    const card = (await cards()).find(({ key }) => key.startsWith("waits:"))
    if (card === undefined || !("does" in card.no)) throw new Error("nothing to put off")
    await app.putOff(card.no.does.input as Parameters<typeof app.putOff>[0])
    for (const day of ["2028-01-10", "2028-01-11", "2028-01-14", "2028-01-15"] as const) {
      await wakeUp(day)
      expect(await opens()).toMatchObject({ due: "2027-01-10", date: day })
    }
  })

  it("go on asking about such a payment when the next statement is out", async () => {
    const accounts = [
      accountRow("Main bank"),
      cardRow("Everyday card", { position: 1, statementDay: 10, dueDay: 10 }),
    ]
    app = await open({ ...start, accounts, items: [planned("2027-02-09")] })
    for (const day of ["2027-01-11", "2027-02-10", "2027-02-11", "2027-02-12"] as const) {
      await wakeUp(day)
      expect([day, (await kinds()).includes("waits")]).toEqual([day, day > "2027-02-09"])
    }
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
