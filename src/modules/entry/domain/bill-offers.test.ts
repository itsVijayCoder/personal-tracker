import { describe, expect, it } from "vitest"
import type { Entry } from "@/modules/money/domain"
import type { MoneySnapshot } from "@/modules/timeline/domain"
import { bank, card, entry, savings } from "../../../../tests/fixtures/money"
import { bill, type Given, holds, snapshot, today } from "../../../../tests/fixtures/timeline"
import { billKey, billOffersFor, billPaid } from "./bill-offers"

/* Christmas Day 2026. The card owes ₹3,000 of its bill of 20 December, due on 8 January. */

const facts = (change: Given = {}): MoneySnapshot =>
  snapshot({
    accounts: [holds(bank, 38_400_00), holds(card, -3_000_00), holds(savings, 0)],
    bills: [bill()],
    ...change,
  })
const move = (change: Partial<Entry> = {}) =>
  entry({ kind: "move", toAccountId: "card", date: today, amount: 3_000_00, ...change })

const nothingSaid = { bills: {}, repeat: null, paysOff: null }
interface Asking {
  before?: readonly Entry[]
  said?: Partial<Parameters<typeof billOffersFor>[0]>
}
const offers = (one: Entry, world = facts(), { before = [], said = {} }: Asking = {}) =>
  billOffersFor({ ...nothingSaid, ...said }, { entry: one, before }, world)
const paid = (one: Entry, world = facts(), { before = [], said = {} }: Asking = {}) =>
  billPaid(offers(one, world, { before, said }), { entry: one, before }, world)
const answers = (...given: Parameters<typeof offers>) =>
  offers(...given).map(({ bill: { statementDate }, answer }) => [statementDate, answer])
const says = (statementDate: Entry["date"], is: boolean) => ({
  bills: { [billKey("card", statementDate)]: is },
})

describe("a transfer to a card with an open bill", () => {
  it("is for that bill until somebody says no, whatever the amount and the day it is due", () => {
    expect(offers(move())).toMatchObject([
      {
        ...{ cardId: "card", name: "Everyday card", amount: 3_000_00, isAlike: true },
        answer: "yes",
      },
    ])
    expect(offers(move({ amount: 100_00 }))).toMatchObject([{ isAlike: false, answer: "yes" }])
    expect(paid(move())).toBe("2026-12-20")
    const said = says("2026-12-20", false)
    expect(answers(move(), facts(), { said })).toEqual([["2026-12-20", "no"]])
    expect(paid(move(), facts(), { said })).toBeNull()
  })

  it("is asked about with what is left", () => {
    const accounts = [holds(card, -2_500_00)]
    const world = facts({ bills: [bill({ paid: 500_00 })], accounts })
    expect(offers(move(), world)).toMatchObject([{ amount: 2_500_00, isAlike: true }])
  })

  it("pays no bill that was made after it", () => {
    expect(answers(move({ date: "2026-12-19" }))).toEqual([])
    // Typed after the statement of that day, so it was not on it.
    expect(answers(move({ date: "2026-12-20" }))).toHaveLength(1)
    expect(answers(move({ date: "2026-12-21" }))).toHaveLength(1)
  })

  it("is not asked about that of another card, or when it lies ahead", () => {
    expect(offers(move({ toAccountId: "second-card" }))).toEqual([])
    expect(offers(move({ date: "2026-12-26" }))).toEqual([])
    expect(paid(move({ date: "2026-12-26" }))).toBeUndefined()
  })

  it("is what only a transfer to it is asked about", () => {
    expect(offers(entry({ accountId: "card", date: today }))).toEqual([])
    expect(offers(move({ toAccountId: "savings" }))).toEqual([])
  })

  it("does not count itself as paid when it is changed", () => {
    const accounts = [holds(card, 0)]
    const world = facts({ accounts, bills: [bill({ paid: 3_000_00 })] })
    const before = [move({ id: "pays" })]
    expect(offers(move({ id: "pays", note: "Late" }), world, { before })).toMatchObject([
      { amount: 3_000_00, answer: "yes" },
    ])
  })

  it("keeps what was said when it is changed", () => {
    const before = [move({ id: "else", notForBill: true })]
    const after = move({ id: "else", amount: 200_00 })
    expect(answers(after, facts(), { before })).toEqual([["2026-12-20", "no"]])
    // It did not go to the card, so nothing was said yet.
    const other = [move({ id: "else", toAccountId: "savings", notForBill: true })]
    expect(answers(after, facts(), { before: other })).toEqual([["2026-12-20", "yes"]])
  })
})

describe("a transfer to a card whose bill the app took as paid", () => {
  // The older bill was due on 8 December, and nobody has recorded a payment of it.
  const older = bill({ statementDate: "2026-11-20", dueDate: "2026-12-08", amount: 3_000_00 })
  const both = bill()
  const world = facts({
    accounts: [holds(bank, 38_400_00), holds(card, -900_00)],
    bills: [
      {
        ...older,
        bills: [...older.bills, ...both.bills],
        days: [{ date: "2026-12-15", after: 0, change: -900_00, paid: 0, paidElse: 0 }],
      },
    ],
  })
  const early = move({ date: "2026-12-10" })

  it("is asked about by its day, however late, and needs an answer", () => {
    expect(offers(early, world)).toMatchObject([
      { bill: { statementDate: "2026-11-20" }, amount: 3_000_00, answer: "yes" },
    ])
    expect(answers({ ...early, amount: 100_00 }, world)).toEqual([["2026-11-20", null]])
    expect(paid({ ...early, amount: 100_00 }, world)).toBeUndefined()
  })

  it("needs one too when it repeats or pays all that is owed, however alike", () => {
    const repeat = { unit: "month", every: 1 } as const
    expect(answers(early, world, { said: { repeat } })).toEqual([["2026-11-20", null]])
    const paysOff = { cardId: "card", statementDate: null }
    expect(answers(early, world, { said: { paysOff } })).toEqual([["2026-11-20", null]])
  })

  it("is asked about the older bill first, then about the open one", () => {
    // Nobody can tell from the amount.
    expect(answers(move(), world)).toEqual([["2026-11-20", null]])
    const said = says("2026-11-20", false)
    expect(answers(move(), world, { said })).toEqual([
      ["2026-11-20", "no"],
      ["2026-12-20", "yes"],
    ])
    expect(paid(move(), world, { said })).toBe("2026-12-20")
    const yes = says("2026-11-20", true)
    expect(answers(move(), world, { said: yes })).toEqual([["2026-11-20", "yes"]])
    expect(paid(move(), world, { said: yes })).toBe("2026-11-20")
  })

  it("is for the newer bill when it is not for the older one, also with nothing left there", () => {
    const quiet = facts({
      accounts: [holds(bank, 38_400_00), holds(card, 0)],
      bills: [{ ...older, bills: [...older.bills, ...both.bills] }],
    })
    const said = says("2026-11-20", false)
    expect(answers(move(), quiet, { said })).toEqual([["2026-11-20", "no"]])
    expect(paid(move(), quiet, { said })).toBe("2026-12-20")
    // In the time of the older bill, "no" is all that there is to say.
    expect(paid(early, quiet, { said })).toBeNull()
  })
})
