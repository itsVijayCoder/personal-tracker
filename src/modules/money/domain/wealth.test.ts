import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { rupees } from "@/shared/money"
import type { BehaviourId } from "./behaviours"
import type { MoneyHistory } from "./months"
import { differenceOf, haveIn, oweIn, overTime, wealthIn } from "./wealth"

const own = (id: string, behaviour: BehaviourId) => ({ id, holder: "me" as const, behaviour })
const person = (id: string) => ({ id, holder: "person" as const })
const bank = own("bank", "spend")
const savings = own("savings", "aside")
const card = own("card", "card")
const loan = own("loan", "loan")
const ravi = person("ravi")
const meena = person("meena")
const everybody = [bank, savings, card, loan, ravi, meena]

describe("what is had and owed", () => {
  it("puts every account and person in one part", () => {
    const amounts = { bank: 500, savings: 300, card: -120, loan: -1_000, ravi: 80, meena: -30 }
    const wealth = wealthIn(
      everybody.map((one) => ({ ...one, balance: amounts[one.id as "bank"] })),
    )
    expect(wealth).toEqual({
      ...{ inAccounts: 800, owedToYou: 80, youOwe: -30, cards: -120, loans: -1_000 },
    })
    expect(haveIn(wealth)).toBe(800)
    expect(oweIn(wealth)).toBe(1_150)
    expect(differenceOf(wealth)).toBe(-270)
  })

  it("does not take money on one card off what is owed on another", () => {
    const other = own("other card", "card")
    const wealth = wealthIn([
      { ...card, balance: -1_000 },
      { ...other, balance: 200 },
      { ...loan, balance: 30 },
    ])
    expect(oweIn(wealth)).toBe(1_000)
    expect(wealth.owedToYou).toBe(230)
    expect(differenceOf(wealth)).toBe(-770)
  })

  it("leaves nothing out and counts nothing twice", async () => {
    await fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.constantFrom(...everybody), fc.integer({ min: -1e9, max: 1e9 }))),
        (drawn) => {
          const all = drawn.map(([one, balance]) => ({ ...one, balance }))
          const wealth = wealthIn(all)
          expect(differenceOf(wealth)).toBe(all.reduce((sum, { balance }) => sum + balance, 0))
          expect(haveIn(wealth) + wealth.owedToYou - oweIn(wealth)).toBe(differenceOf(wealth))
        },
      ),
    )
  })

  it("has no minus zero", () => {
    expect(Object.is(oweIn(wealthIn([{ ...bank, balance: 5 }])), 0)).toBe(true)
  })
})

describe("what was had and owed over time", () => {
  const history = (balances: MoneyHistory["balances"]): MoneyHistory => ({
    today: "2026-12-25",
    months: [
      { name: "2026-11", start: "2026-10-31", end: "2026-11-29", flows: null },
      { name: "2026-12", start: "2026-11-30", end: "2026-12-30", flows: null },
    ],
    balances,
  })
  const all = { accounts: [bank, savings, card], people: [ravi] }

  it("has the end of each month, the first from before them and the last from now", () => {
    const found = overTime(
      history([
        { accountId: "bank", ends: [rupees(10), rupees(20), rupees(30)] },
        { accountId: "ravi", ends: [0, rupees(5), rupees(5)] },
      ]),
      all,
    )
    expect(found?.points.map(({ month }) => month)).toEqual(["2026-10", "2026-11", "2026-12"])
    expect(found?.points.map(({ wealth }) => wealth && haveIn(wealth))).toEqual([
      rupees(10),
      rupees(20),
      rupees(30),
    ])
    expect(found?.points.map(({ wealth }) => wealth && differenceOf(wealth))).toEqual([
      rupees(10),
      rupees(25),
      rupees(35),
    ])
    expect(found?.addedLater).toEqual([])
  })

  it("is not known before the first account was, whoever else was there", () => {
    const found = overTime(
      history([
        { accountId: "bank", ends: [null, rupees(20), rupees(30)] },
        { accountId: "ravi", ends: [rupees(5), rupees(5), rupees(5)] },
      ]),
      all,
    )
    expect(found?.points[0]?.wealth).toBeNull()
    expect(found?.addedLater).toEqual([])
  })

  it("names what was added on the way, as the line jumps there", () => {
    const found = overTime(
      history([
        { accountId: "bank", ends: [rupees(10), rupees(10), rupees(10)] },
        { accountId: "savings", ends: [null, null, rupees(500)] },
        { accountId: "card", ends: [null, -rupees(1), -rupees(1)] },
        { accountId: "ravi", ends: [null, null, rupees(5)] },
      ]),
      all,
    )
    expect(found?.addedLater).toEqual(["savings", "card"])
  })

  it("is not worked out while the lists do not know an account yet", () => {
    const ends = [rupees(10), rupees(10), rupees(10)]
    expect(overTime(history([{ accountId: "new", ends }]), all)).toBeNull()
  })
})
