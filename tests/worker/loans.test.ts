import { describe, expect, it } from "vitest"
import { findCards } from "../../src/modules/decisions/domain"
import { amountLimits, cardBills } from "../../src/modules/money/domain"
import { debtOf, payoffWith, planFor, raised, safeToSpend } from "../../src/modules/timeline/domain"
import type { DateKey } from "../../src/shared/date"
import { newId } from "../../src/shared/id"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  idOf,
  itemRow,
  startCategories,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import type { MoneyApp } from "../memory/money-app"
import type { Start } from "../memory/world"
import { inD1, moneyWorlds, refusal } from "./money-worlds"

/*
 * Christmas Day 2026. ₹60,000 in the bank, ₹20,000 on the card, all of it on the bill that is due on
 * 8 January. The bike costs 12% and the old laptop 24%.
 */
const bank = idOf("Main bank")
const card = idOf("Everyday card")
const bike = idOf("Bike loan")
const laptop = idOf("Laptop loan")
/** What the sheet shows with ₹5,000 extra. */
const faster = {
  ...{ loanId: laptop, was: 3_000_00, now: 8_000_00, payerId: bank },
  from: "2027-01-05",
} as const
const moved = "This was changed somewhere else in the meantime."

const pays = (name: string, amount: number, rateBps: number | null, change: object = {}) =>
  itemRow(`${name} payment`, {
    ...({
      entryKind: "move",
      label: "loan",
      toAccountId: idOf(name),
      seriesId: idOf(name),
    } as const),
    ...{ amount, rateBps, startsOn: "2027-01-05", categoryId: null, ...change },
  })
const loanRow = (name: string, position: number) =>
  accountRow(name, { position, typeId: typeOf("Loan").id })
const household = (change: Start = {}): Start => ({
  accountTypes: startTypes,
  accounts: [
    accountRow("Main bank"),
    cardRow("Everyday card", { position: 1 }),
    accountRow("Savings", { position: 2, typeId: typeOf("Savings").id }),
    loanRow("Bike loan", 3),
    loanRow("Laptop loan", 4),
  ],
  balanceChecks: [
    checkRow("Main bank", 60_000_00),
    checkRow("Everyday card", -20_000_00, { date: "2026-12-20", ofStatement: true }),
    checkRow("Savings", 30_000_00),
    checkRow("Bike loan", -90_000_00),
    checkRow("Laptop loan", -40_000_00),
  ],
  categories: startCategories,
  items: [pays("Bike loan", 4_000_00, 1200), pays("Laptop loan", 3_000_00, 2400)],
  ...change,
})
const safe = async (app: MoneyApp) => safeToSpend(await app.snapshot()).amount
const figures = async (app: MoneyApp) => {
  const snapshot = await app.snapshot()
  const { accounts } = await app.lists()
  return {
    safe: safeToSpend(snapshot),
    debt: debtOf(snapshot),
    accounts: accounts.map((one) => ({ ...one, version: 0 })),
    month: (await app.month({})).totals,
  }
}

describe.each(moneyWorlds)("Make this my plan in %s", (_, open) => {
  it("raises the payment of the dearest loan from its next day on, as the slider said", async () => {
    const app = await open(household())
    const before = await app.snapshot()
    const plan = planFor(debtOf(before), 5_000_00)
    const was = await safe(app)
    await app.saveLoanPlan(faster)
    expect(await app.account("Laptop loan")).toMatchObject({
      payment: { amount: 8_000_00, paidFromId: bank },
    })
    expect(await app.account("Bike loan")).toMatchObject({ payment: { amount: 4_000_00 } })
    const after = await app.snapshot()
    expect(plan).toMatchObject({ loan: { id: laptop }, now: 8_000_00 })
    expect(payoffWith(after, 0)).toEqual(payoffWith(before, 5_000_00))
    expect(await safe(app)).toBe(was - 5_000_00)
    expect(safeToSpend(raised(before, { loanId: laptop, amount: 8_000_00 }))).toEqual(
      safeToSpend(after),
    )
  })

  it("keeps the payment of today at what it was", async () => {
    const app = await open(household())
    app.clock.today = "2027-01-05"
    app.clock.now = Date.parse("2027-01-05T06:00:00Z")
    const before = await app.snapshot()
    await app.saveLoanPlan({ ...faster, from: "2027-02-05" })
    const after = await app.snapshot()
    const of = after.items.filter(({ item }) => item.toAccountId === laptop)
    expect(of.map(({ item }) => [item.startsOn, item.endsOn, item.amount])).toEqual(
      expect.arrayContaining([
        ["2027-01-05", "2027-02-04", 3_000_00],
        ["2027-02-05", null, 8_000_00],
      ]),
    )
    expect(payoffWith(after, 0)).toEqual(payoffWith(before, 5_000_00))
  })

  it("goes with one Undo", async () => {
    const app = await open(household())
    const before = await figures(app)
    const saved = await app.saveLoanPlan(faster)
    await app.undo(saved)
    expect(await figures(app)).toEqual(before)
  })

  it("is not lost to a form of the loan that was open before it", async () => {
    const app = await open(household())
    const { id, version, typeId, behaviour, colour } = await app.account("Laptop loan")
    const form = {
      ...{ id, version, typeId, behaviour, colour, name: "Old laptop", opening: null },
      details: { rateBps: 2400, payment: 3_000_00, paymentDay: 5, paidFromId: bank },
    }
    await app.saveLoanPlan(faster)
    const was = await safe(app)
    expect(await refusal(app.saveAccount(form))).toBe(moved)
    expect(await app.account("Laptop loan")).toMatchObject({ payment: { amount: 8_000_00 } })
    expect(await safe(app)).toBe(was)
  })

  it("is stored once when it is sent twice", async () => {
    const app = await open(household())
    await app.saveLoanPlan(faster)
    const revision = await app.revision()
    expect(await app.saveLoanPlan(faster)).toMatchObject({ changeId: null })
    expect(await app.revision()).toBe(revision)
  })

  it.each([
    ["the payment is another one by now", { was: 2_000_00, now: 7_000_00 }],
    ["another loan comes first", { loanId: bike, was: 4_000_00, now: 9_000_00 }],
    ["the loan is not there", { loanId: newId(), was: 4_000_00, now: 9_000_00 }],
    ["another account pays it by now", { payerId: idOf("Savings") }],
    ["it begins on another day by now", { from: "2027-02-05" as const }],
  ])("is refused when %s", async (_name, change) => {
    const app = await open(household())
    expect(await refusal(app.saveLoanPlan({ ...faster, ...change }))).toBe(moved)
    expect(await app.rows("items")).toHaveLength(2)
  })

  it("changes nothing that is safe to spend when an account pays that does not count", async () => {
    const paidFrom = { accountId: idOf("Savings") }
    const app = await open(
      household({
        items: [pays("Bike loan", 4_000_00, 1200), pays("Laptop loan", 3_000_00, 2400, paidFrom)],
      }),
    )
    const was = await safe(app)
    await app.saveLoanPlan({ ...faster, payerId: idOf("Savings") })
    expect(await safe(app)).toBe(was)
  })
})

const fresh = (change: object = {}, details: object = {}) => ({
  ...{ id: newId(), version: 0, name: "Card balance", typeId: typeOf("Loan").id },
  ...({ behaviour: "loan", colour: "plum", opening: 0 } as const),
  details: {
    ...{ rateBps: 1800, payment: 2_000_00, paymentDay: 10, paidFromId: bank },
    ...details,
  },
  ...change,
})

describe.each(moneyWorlds)("Move to a loan in %s", (_, open) => {
  it("moves ₹20,000 of a card to a new loan, and then only its payment counts", async () => {
    const app = await open(household({ items: [] }))
    const before = await app.lists()
    expect(before.accounts.find(({ id }) => id === card)?.balance).toBe(-20_000_00)
    const was = await safe(app)
    const newLoan = fresh()
    const about = { id: newId(), cardId: card, loanId: newLoan.id, amount: 20_000_00, newLoan }
    await app.moveToLoan(about)
    expect(await app.account("Everyday card")).toMatchObject({ balance: 0 })
    expect(await app.account("Card balance")).toMatchObject({
      balance: -20_000_00,
      loan: { rateBps: 1800, paymentDay: 10 },
      payment: { amount: 2_000_00, paidFromId: bank },
    })
    const { totals } = await app.month({})
    expect(totals).toMatchObject({ income: 0, spending: 0 })
    // The bill of ₹20,000 is kept back no more, and the payment of 10 January is.
    expect(await safe(app)).toBe(was + 20_000_00 - 2_000_00)
    expect(await app.rows("transactions")).toMatchObject([
      { kind: "move", accountId: newLoan.id, toAccountId: card, date: "2026-12-25" },
    ])
  })

  it("moves a part into a loan that is there", async () => {
    const app = await open(household())
    await app.moveToLoan({
      ...{ id: newId(), cardId: card, loanId: bike, amount: 5_000_00, newLoan: null },
    })
    expect(await app.account("Everyday card")).toMatchObject({ balance: -15_000_00 })
    expect(await app.account("Bike loan")).toMatchObject({ balance: -95_000_00 })
  })

  it("goes with one Undo, with the loan that it made", async () => {
    const app = await open(household())
    const before = await figures(app)
    const newLoan = fresh()
    const saved = await app.moveToLoan({
      ...{ id: newId(), cardId: card, loanId: newLoan.id, amount: 20_000_00, newLoan },
    })
    await app.undo(saved)
    expect(await figures(app)).toEqual(before)
    expect(await app.rows("transactions")).toEqual([])
    expect(await app.rows("items")).toHaveLength(2)
  })

  it("is stored once when it is sent twice", async () => {
    const app = await open(household())
    const newLoan = fresh()
    const about = { id: newId(), cardId: card, loanId: newLoan.id, amount: 20_000_00, newLoan }
    await app.moveToLoan(about)
    expect(await app.moveToLoan(about)).toMatchObject({ changeId: null })
    expect(await app.rows("transactions")).toHaveLength(1)
    expect(await app.rows("accounts")).toHaveLength(6)
  })

  it.each([
    ["more than the card owes", { amount: 20_000_01 }],
    ["from something that is no card", { cardId: bank }],
    ["into something that is no loan", { loanId: bank }],
    ["into a loan that is not there", { loanId: newId() }],
  ])("is refused with %s", async (_name, change) => {
    const app = await open(household())
    const about = { id: newId(), cardId: card, loanId: bike, amount: 1_000_00, newLoan: null }
    expect(await refusal(app.moveToLoan({ ...about, ...change }))).not.toBe("stored")
    expect(await app.rows("transactions")).toEqual([])
  })

  it.each([
    ["a name that is taken", { name: "Bike loan" }, {}],
    ["another type", { typeId: typeOf("Savings").id, behaviour: "aside" }, {}],
    ["no payment", {}, { payment: undefined }],
    ["an account that cannot pay it", {}, { paidFromId: card }],
  ])("is refused for a new loan with %s", async (_name, change, details) => {
    const app = await open(household())
    const newLoan = fresh(change, details)
    const about = { id: newId(), cardId: card, loanId: newLoan.id, amount: 1_000_00, newLoan }
    expect(await refusal(app.moveToLoan(about))).not.toBe("stored")
    expect(await app.rows("accounts")).toHaveLength(5)
  })

  it("leaves what was taken as paid of an older bill as it is", async () => {
    const app = await open(household())
    app.clock.today = "2027-01-12"
    app.clock.now = Date.parse("2027-01-12T06:00:00Z")
    await app.assumeBills()
    await app.saveEntry({
      ...{ id: newId(), version: 0, kind: "out", accountId: card, toAccountId: null },
      ...{ amount: 7_000_00, date: "2027-01-12", note: "", categoryId: categoryOf("Food").id },
      ...{ beforeCheck: false, toBeforeCheck: false },
    })
    const [owes, holds] = [
      (await app.account("Everyday card")).balance,
      (await app.account("Main bank")).balance,
    ]
    expect(owes).toBe(-7_000_00)
    await app.moveToLoan({
      ...{ id: newId(), cardId: card, loanId: bike, amount: 7_000_00, newLoan: null },
    })
    expect((await app.account("Everyday card")).balance).toBe(0)
    expect((await app.account("Main bank")).balance).toBe(holds)
  })

  /** Goes on to a day, without the job. */
  const until = (app: MoneyApp, day: DateKey) => {
    app.clock.today = day
    app.clock.now = Date.parse(`${day}T06:00:00Z`)
  }
  const shoes = (amount: number, date: DateKey) => ({
    ...{ id: newId(), version: 0, kind: "out" as const, accountId: card, toAccountId: null },
    ...{ amount, date, note: "", categoryId: categoryOf("Food").id },
    ...{ beforeCheck: false, toBeforeCheck: false },
  })

  it.each([
    ["all of it", 9_000_00, 0],
    ["a part of it", 4_000_00, 5_000_00],
  ])(
    "N1: pays %s of the bill that is open, though the one before was taken as paid",
    async (_name, amount, left) => {
      const app = await open(household())
      until(app, "2027-01-12")
      await app.assumeBills()
      await app.saveEntry(shoes(9_000_00, "2027-01-12"))
      until(app, "2027-01-25")
      await app.assumeBills()
      await app.makeStatements()
      await app.moveToLoan({
        ...{ id: newId(), cardId: card, loanId: bike, amount, newLoan: null },
      })
      const holds = (await app.account("Main bank")).balance
      const { cards } = await app.snapshot()
      expect(cards.flatMap((facts) => cardBills(facts, "2027-01-25")).at(-1)).toMatchObject({
        left,
        taken: 0,
      })
      // The day after the one on which the bill is due. Two loans are paid on the 5th. What is left of
      // a bill that was paid in part waits for a person, as always.
      until(app, "2027-02-09")
      await app.assumeBills()
      expect((await app.account("Everyday card")).balance).toBe(0 - left)
      expect((await app.account("Main bank")).balance).toBe(holds - 7_000_00)
    },
  )

  it.each([
    ["a loan that is there", false],
    ["a new one", true],
  ])(
    "C2: is refused for what was taken as paid since it was opened, to %s",
    async (_name, isNew) => {
      const app = await open(household())
      until(app, "2027-01-08")
      await app.assumeBills()
      const owed = 0 - (await app.account("Everyday card")).balance
      expect(owed).toBe(20_000_00)
      until(app, "2027-01-09")
      expect((await app.account("Everyday card")).balance).toBe(0)
      const rows = await app.rows("transactions")
      const newLoan = isNew ? fresh() : null
      const about = {
        id: newId(),
        cardId: card,
        loanId: newLoan?.id ?? bike,
        amount: owed,
        newLoan,
      }
      expect(await refusal(app.moveToLoan(about))).toBe("That is more than the card owes.")
      expect(await app.rows("transactions")).toEqual(rows)
    },
  )
})

it("a loan that was used since is not undone in the database", async () => {
  const app = await inD1(household())
  const newLoan = fresh()
  const about = { cardId: card, loanId: newLoan.id }
  const saved = await app.moveToLoan({ ...about, id: newId(), amount: 10_000_00, newLoan })
  await app.moveToLoan({ ...about, id: newId(), amount: 5_000_00, newLoan: null })
  expect(await refusal(app.undo(saved))).toMatch(/^(?!stored|[Ii]mpossible)/)
  expect(await app.account("Card balance")).toMatchObject({ balance: -15_000_00 })
})

describe.each(moneyWorlds)("the payment of a loan that is paid off, in %s", (_, open) => {
  /** Nothing is owed on the laptop any more, and its ₹3,000 a month goes on. */
  const cleared = (change: Start = {}) => {
    const { balanceChecks = [], ...rest } = household(change)
    const own = checkRow("Laptop loan", 0)
    return { ...rest, balanceChecks: balanceChecks.map((one) => (one.id === own.id ? own : one)) }
  }
  const toBike = {
    loanId: laptop,
    amount: 3_000_00,
    to: { loanId: bike, was: 4_000_00, payerId: bank },
  }
  const planned = async (app: MoneyApp) =>
    (await app.snapshot()).items.map(({ item }) => [item.toAccountId, item.amount])

  it("moves nowhere by itself", async () => {
    const app = await open(cleared())
    app.clock.today = "2027-02-10"
    app.clock.now = Date.parse("2027-02-10T06:00:00Z")
    await app.assumeBills()
    const amounts = new Map((await planned(app)).map(([id, amount]) => [id, amount]))
    expect(amounts).toEqual(
      new Map([
        [bike, 4_000_00],
        [laptop, 3_000_00],
      ]),
    )
  })

  it("moves to the next loan in one step, and back with one Undo", async () => {
    const app = await open(cleared())
    const before = await figures(app)
    const saved = await app.endLoanPayment(toBike)
    expect(await planned(app)).toEqual([[bike, 7_000_00]])
    expect(await app.account("Bike loan")).toMatchObject({
      payment: { amount: 7_000_00, stopped: false },
    })
    expect(await app.account("Laptop loan")).toMatchObject({ payment: { stopped: true } })
    expect(await safe(app)).toBe(before.safe.amount - 3_000_00)
    await app.undo(saved)
    expect(await figures(app)).toEqual(before)
  })

  it("is not lost to a form of either loan that was open before it", async () => {
    const app = await open(cleared())
    const forms = await Promise.all(
      ["Bike loan", "Laptop loan"].map(async (name) => {
        const { id, version, typeId, behaviour, colour, payment } = await app.account(name)
        const amount = payment?.amount ?? 0
        return {
          ...{ id, version, typeId, behaviour, colour, name: `Old ${name}`, opening: null },
          details: { rateBps: null, payment: amount, paymentDay: 5, paidFromId: bank },
        }
      }),
    )
    await app.endLoanPayment(toBike)
    for (const form of forms) expect(await refusal(app.saveAccount(form))).toBe(moved)
    expect(await planned(app)).toEqual([[bike, 7_000_00]])
  })

  it("begins on its new day when it starts again before it was ever paid", async () => {
    const app = await open(cleared())
    await app.endLoanPayment({ ...toBike, to: null })
    await app.moveToLoan({
      ...{ id: newId(), cardId: card, loanId: laptop, amount: 5_000_00, newLoan: null },
    })
    const { id, version, typeId, behaviour, colour, name } = await app.account("Laptop loan")
    const was = await safe(app)
    await app.saveAccount({
      ...{ id, version, typeId, behaviour, colour, name, opening: null },
      details: { rateBps: 2400, payment: 3_000_00, paymentDay: 27, paidFromId: bank },
    })
    const [again] = (await app.snapshot()).items.filter(({ item }) => item.toAccountId === laptop)
    expect(again?.item).toMatchObject({ startsOn: "2026-12-27", endsOn: null, rule: { day: 27 } })
    expect(await safe(app)).toBe(was - 3_000_00)
  })

  it("can only stop", async () => {
    const app = await open(cleared())
    const was = await safe(app)
    const saved = await app.endLoanPayment({ ...toBike, to: null })
    expect(await planned(app)).toEqual([[bike, 4_000_00]])
    expect(await safe(app)).toBe(was)
    expect(await app.endLoanPayment({ ...toBike, to: null })).toMatchObject({ changeId: null })
    await app.undo(saved)
    expect(await planned(app)).toHaveLength(2)
  })

  it("is stored once when it is sent twice", async () => {
    const app = await open(cleared())
    await app.endLoanPayment(toBike)
    expect(await app.endLoanPayment(toBike)).toMatchObject({ changeId: null })
    expect(await planned(app)).toEqual([[bike, 7_000_00]])
  })

  it.each([
    ["the loan owes something again", household(), toBike],
    ["its payment is another one", cleared(), { ...toBike, amount: 2_000_00 }],
    [
      "the next loan is paid something else",
      cleared(),
      { ...toBike, to: { ...toBike.to, was: 1_00 } },
    ],
    [
      "another loan is the next one",
      cleared(),
      { ...toBike, to: { loanId: laptop, was: 3_000_00, payerId: bank } },
    ],
    [
      "another account pays the next loan",
      cleared(),
      { ...toBike, to: { ...toBike.to, payerId: idOf("Savings") } },
    ],
  ])("is refused when %s", async (_name, start, input) => {
    const app = await open(start)
    const before = await app.rows("items")
    expect(await refusal(app.endLoanPayment(input))).toBe(moved)
    expect(await app.rows("items")).toEqual(before)
  })

  it("does not move where both are more than any payment can be", async () => {
    const was = amountLimits.most - 1_000_00
    const items = [pays("Bike loan", was, 1200), pays("Laptop loan", 3_000_00, 2400)]
    const app = await open(cleared({ items }))
    const before = await planned(app)
    expect(await refusal(app.endLoanPayment({ ...toBike, to: { ...toBike.to, was } }))).toBe(
      "Together they are more than one payment can be.",
    )
    expect(await planned(app)).toEqual(before)
    // So Home offers only to stop it.
    const [asked] = findCards(await app.home(), String)
    expect(asked).toMatchObject({ yes: { label: "Stop the payment" }, no: { label: "Got it" } })
  })

  it("starts again when the loan is saved once something is owed on it", async () => {
    const app = await open(cleared())
    await app.endLoanPayment({ ...toBike, to: null })
    const save = async (change: object = {}, details: object = {}) => {
      const { id, version, typeId, behaviour, colour, name } = await app.account("Laptop loan")
      return app.saveAccount({
        ...{ id, version, typeId, behaviour, colour, name, opening: null, ...change },
        details: {
          ...{ rateBps: 2400, payment: 3_000_00, paymentDay: 5, paidFromId: bank },
          ...details,
        },
      })
    }
    // While nothing is owed, another colour starts nothing.
    await save({ colour: "plum" })
    expect(await planned(app)).toEqual([[bike, 4_000_00]])

    await app.moveToLoan({
      ...{ id: newId(), cardId: card, loanId: laptop, amount: 5_000_00, newLoan: null },
    })
    expect(debtOf(await app.snapshot()).unplanned).toMatchObject([{ id: laptop }])
    app.clock.now += 1_000
    const before = await figures(app)
    const saved = await save({}, { payment: 1_000_00 })
    expect(await planned(app)).toEqual(
      expect.arrayContaining([
        [bike, 4_000_00],
        [laptop, 1_000_00],
      ]),
    )
    expect(await app.account("Laptop loan")).toMatchObject({
      payment: { amount: 1_000_00, stopped: false },
    })
    await app.undo(saved)
    expect(await figures(app)).toEqual(before)
  })
})
