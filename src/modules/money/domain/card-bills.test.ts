import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { addDays, type DateKey } from "@/shared/date"
import { at, card, check, entry, secondCard } from "../../../../tests/fixtures/money"
import { overAt } from "../../../../tests/fixtures/timeline"
import {
  balanceOf,
  type CardAccount,
  cardBills,
  cardFacts,
  type CardStatement,
  changeOf,
  chargedLate,
  type Entry,
  nextBill,
  openBill,
} from "."

const today = "2026-12-25"

/** The card was at zero on 1 December, so its bill of the 20th is what the entries make it. */
const start = check({ accountId: "card", amount: 0, date: "2026-12-01", checkedAt: at(1, 10) })
const charge = (date: DateKey, amount: number, change: Partial<Entry> = {}) =>
  entry({ accountId: "card", date, amount, ...change })
const payment = (date: DateKey, amount: number, change: Partial<Entry> = {}) =>
  entry({ kind: "move", toAccountId: "card", date, amount, ...change })
const statement = (change: Partial<CardStatement> = {}): CardStatement => ({
  accountId: "card",
  statementDate: "2026-12-20",
  dueDate: "2027-01-08",
  ...{ endsOn: null, paidFromId: null },
  amount: 3_000_00,
  confirmed: true,
  reopened: false,
  ...change,
})

const isOf =
  ({ id }: CardAccount) =>
  (one: Entry) =>
    changeOf(one, id) !== 0

/** What the app shows of the card: the open bill with what is left on it, and the next one. */
function shown(
  entries: readonly Entry[],
  {
    account = card,
    statements = [],
    checks = [start],
    on = today,
  }: {
    account?: CardAccount
    statements?: CardStatement[]
    checks?: (typeof start)[]
    on?: DateKey
  } = {},
) {
  const latest = checks.at(-1) ?? start
  const owed = -balanceOf(account, latest, entries, on)
  const facts = cardFacts(
    { account, statements, checks, entries: entries.filter(isOf(account)) },
    on,
    overAt,
  )
  const open = openBill(cardBills(facts, on))
  return {
    open: open === undefined ? [] : [[open.statementDate, open.dueDate, open.left]],
    next: nextBill(account, facts, { owed, left: open?.left ?? 0 }, on),
  }
}
const lunch = charge("2026-12-10", 3_000_00)

describe("the days of a bill", () => {
  it("statement day 20 with due day 8 is due on 8 January", () => {
    expect(shown([lunch]).open).toEqual([["2026-12-20", "2027-01-08", 3_000_00]])
  })

  it("statement day 5 with due day 25 is due the same month", () => {
    const books = charge("2026-12-03", 700_00, { accountId: "second-card" })
    const checks = [{ ...start, accountId: "second-card" }]
    expect(shown([books], { account: secondCard, checks }).open).toEqual([
      ["2026-12-05", "2026-12-25", 700_00],
    ])
  })

  it("a due day equal to the statement day is a month later", () => {
    const account = { ...card, card: { ...card.card, dueDay: 20 } }
    expect(shown([lunch], { account }).open).toEqual([["2026-12-20", "2027-01-20", 3_000_00]])
  })

  it("statement and due days hold across the end of a month and of February", () => {
    const account = { ...card, card: { ...card.card, statementDay: 28, dueDay: 15 } }
    const fuel = charge("2027-02-28", 500_00)
    expect(shown([lunch], { account, on: "2027-01-01" }).open).toEqual([
      ["2026-12-28", "2027-01-15", 3_000_00],
    ])
    expect(shown([fuel], { account, on: "2027-03-01" })).toEqual({
      open: [["2027-02-28", "2027-03-15", 500_00]],
      next: { statementDate: "2027-03-28", dueDate: "2027-04-15", amount: 0 },
    })
  })

  it("a bill is made when its statement day has ended", () => {
    const late = charge("2026-12-20", 100_00, { enteredAt: at(20, 23, 59) })
    const onTheDay = shown([lunch, late], { on: "2026-12-20" })
    expect(onTheDay.open).toEqual([])
    expect(onTheDay.next).toEqual({
      statementDate: "2026-12-20",
      dueDate: "2027-01-08",
      amount: 3_100_00,
    })
    expect(shown([lunch, late], { on: "2026-12-21" }).open).toEqual([
      ["2026-12-20", "2027-01-08", 3_100_00],
    ])
  })
})

describe("what is left to pay", () => {
  const left = (...entries: Entry[]) => shown([lunch, ...entries]).open.map((bill) => bill[2])

  it("₹3,000 billed with ₹1,000 paid leaves ₹2,000", () => {
    expect(left(payment("2026-12-22", 1_000_00))).toEqual([2_000_00])
  })

  it("nothing is left once it is paid, in one part or two", () => {
    expect(left(payment("2026-12-22", 3_000_00))).toEqual([])
    expect(left(payment("2026-12-22", 1_000_00), payment("2026-12-24", 2_000_00))).toEqual([])
  })

  it("a payment on the statement day or before it belongs to the bill before", () => {
    expect(left(payment("2026-12-20", 1_000_00))).toEqual([2_000_00])
    expect(left(payment("2026-12-15", 1_000_00))).toEqual([2_000_00])
    // Taken off once: the bill is what was owed after them.
    const { open, next } = shown([lunch, payment("2026-12-20", 1_000_00)])
    expect([open[0]?.[2], next.amount]).toEqual([2_000_00, 0])
  })

  it("a charge after the statement does not raise it, nor does money that left the card", () => {
    const { open, next } = shown([
      lunch,
      charge("2026-12-21", 400_00),
      charge("2026-12-22", 500_00, { kind: "move", toAccountId: "cash" }),
    ])
    expect(open).toEqual([["2026-12-20", "2027-01-08", 3_000_00]])
    expect(next).toEqual({ statementDate: "2027-01-20", dueDate: "2027-02-08", amount: 900_00 })
  })

  it("a refund that brings the card below what is billed lowers what is left", () => {
    const refund = charge("2026-12-23", 800_00, { kind: "back" })
    expect(left(refund)).toEqual([2_200_00])
    // With ₹1,000 charged since, the card still owes more than the bill.
    expect(left(refund, charge("2026-12-22", 1_000_00))).toEqual([3_000_00])
  })

  it("a card in credit has nothing left to pay", () => {
    const { open, next } = shown([lunch, charge("2026-12-23", 5_000_00, { kind: "back" })])
    expect(open).toEqual([])
    expect(next.amount).toBe(0)
    expect(shown([charge("2026-12-10", 100_00, { kind: "back" })]).open).toEqual([])
  })

  it("a payment of today counts, and one dated ahead has not been made", () => {
    // With ₹900 charged since, what the card owes does not say it: 3,000 + 900 − 1,000.
    const since = charge("2026-12-22", 900_00)
    expect(left(since, payment(today, 1_000_00))).toEqual([2_000_00])
    expect(left(payment("2026-12-26", 1_000_00))).toEqual([3_000_00])
  })

  it("two cards with different days do not touch each other", () => {
    const books = charge("2026-12-03", 700_00, { accountId: "second-card" })
    const paidOther = payment("2026-12-22", 200_00, { toAccountId: "second-card" })
    const checks = [{ ...start, accountId: "second-card" }]
    const entries = [lunch, books, paidOther]
    expect(shown(entries).open).toEqual([["2026-12-20", "2027-01-08", 3_000_00]])
    expect(shown(entries, { account: secondCard, checks }).open).toEqual([
      ["2026-12-05", "2026-12-25", 500_00],
    ])
  })
})

describe("the figure of a bill", () => {
  const corrected = charge("2026-12-10", 2_500_00)

  it("follows a correction of an old entry until it is confirmed", () => {
    const waiting = { statements: [statement({ confirmed: false })] }
    // What was charged since keeps the card above ₹3,000, so only the entries can say ₹2,500.
    expect(shown([corrected, charge("2026-12-22", 900_00)], waiting).open).toEqual([
      ["2026-12-20", "2027-01-08", 2_500_00],
    ])

    // Confirmed at ₹3,000, the statement is also the card's last check.
    const checks = [start, check({ ...start, amount: -3_000_00, date: "2026-12-20" })]
    expect(shown([corrected], { statements: [statement()], checks }).open).toEqual([
      ["2026-12-20", "2027-01-08", 3_000_00],
    ])
  })

  it("is still worked out from the entries after a later check of the card", () => {
    const later = check({ ...start, amount: -3_600_00, date: "2026-12-23", checkedAt: at(23, 9) })
    const { open, next } = shown([lunch], { checks: [start, later] })
    expect(open).toEqual([["2026-12-20", "2027-01-08", 3_000_00]])
    expect(next.amount).toBe(600_00)
  })

  it("starts from a check made on the statement day itself", () => {
    const morning = check({ ...start, amount: -3_600_00, date: "2026-12-20", checkedAt: at(20, 9) })
    const evening = charge("2026-12-20", 100_00, { enteredAt: at(20, 20) })
    expect(shown([lunch, evening], { checks: [start, morning] }).open).toEqual([
      ["2026-12-20", "2027-01-08", 3_700_00],
    ])
  })

  it("is never more than a later check says is owed", () => {
    const later = check({ ...start, amount: -1_200_00, date: "2026-12-23", checkedAt: at(23, 9) })
    const { open, next } = shown([lunch], { statements: [statement()], checks: [start, later] })
    expect(open).toEqual([["2026-12-20", "2027-01-08", 1_200_00]])
    expect(next.amount).toBe(0)
  })

  it("has nothing left when a check finds that it was paid outside the app", () => {
    const later = check({ ...start, amount: 0, date: "2026-12-23", checkedAt: at(23, 9) })
    const statements = [statement({ reopened: true })]
    expect(shown([lunch], { statements, checks: [start, later] }).open).toEqual([])
  })

  it("stays settled when the card is used again after such a check", () => {
    const later = check({ ...start, amount: 0, date: "2026-12-23", checkedAt: at(23, 9) })
    const known = { statements: [statement()], checks: [start, later] }
    const lunchAfter = charge("2026-12-24", 240_00)
    const { open, next } = shown([lunch, lunchAfter], known)
    expect(open).toEqual([])
    expect(next.amount).toBe(240_00)
    // What a check left of it is paid off, whatever was bought since.
    const part = { ...later, amount: -1_200_00 }
    const paid = payment("2026-12-24", 1_000_00)
    const left = shown([lunch, lunchAfter, paid], { ...known, checks: [start, part] })
    expect(left.open.map((bill) => bill[2])).toEqual([200_00])
    expect(left.next.amount).toBe(240_00)
    // A second check does not open it again.
    const second = check({ ...start, amount: -240_00, date: "2026-12-25", checkedAt: at(25, 9) })
    const twice = shown([lunch, lunchAfter], { ...known, checks: [start, later, second] })
    expect(twice.open).toEqual([])
  })

  it("is not known when nobody had looked at the card before the statement", () => {
    const later = check({ ...start, amount: -5_000_00, date: "2026-12-23", checkedAt: at(23, 9) })
    const known = { checks: [later], statements: [statement({ confirmed: false })] }
    expect(shown([], known)).toMatchObject({ open: [], next: { amount: 5_000_00 } })
  })

  it("is a plain zero for a card that owes nothing, not one below zero", () => {
    const record = { account: card, statements: [], checks: [start], entries: [] }
    const bills = cardBills(cardFacts(record, today, overAt), today)
    expect(bills.map(({ amount }) => amount)).toEqual([0])
  })

  it("a new card that owes ₹5,000, of which ₹3,000 is billed, has both", () => {
    const opening = check({ ...start, amount: -5_000_00, date: "2026-12-25" })
    const { open, next } = shown([], { statements: [statement()], checks: [opening] })
    expect(open).toEqual([["2026-12-20", "2027-01-08", 3_000_00]])
    expect(next.amount).toBe(2_000_00)
    // Without a bill given, all of it is on the next one.
    expect(shown([], { checks: [opening] })).toMatchObject({ open: [], next: { amount: 5_000_00 } })
  })
})

describe("entries that the shop sent late", () => {
  const early = charge("2026-12-14", 60_00)
  const tea = charge("2026-12-15", 40_00)
  const dinner = charge("2026-12-18", 240_00)
  const onTheDay = charge("2026-12-20", 90_00)
  const entries = [
    early,
    tea,
    dinner,
    onTheDay,
    charge("2026-12-21", 10_00),
    charge("2026-12-18", 20_00, { accountId: "bank" }),
    charge("2026-12-18", 30_00, { kind: "back" }),
    payment("2026-12-18", 50_00),
  ]

  it("are the charges from five days before the statement up to its day", () => {
    expect(chargedLate(entries, "card", "2026-12-20")).toEqual([tea, dinner, onTheDay])
  })

  it("go on the next bill and stay owed", () => {
    // The app had ₹3,240. The real statement says ₹3,000, because dinner was not on it yet.
    const moved = [lunch, { ...dinner, nextBill: true }]
    const real = check({
      ...start,
      amount: -3_000_00,
      date: "2026-12-20",
      checkedAt: at(22, 9),
      ofStatement: true,
    })
    const next = { statementDate: "2027-01-20", dueDate: "2027-02-08", amount: 240_00 }
    const confirmed = { statements: [statement()], checks: [start, real] }
    expect(shown(moved, confirmed)).toEqual({
      open: [["2026-12-20", "2027-01-08", 3_000_00]],
      next,
    })
    // A month later it is part of the bill it was moved to.
    const paid = payment("2027-01-08", 3_000_00)
    expect(shown([...moved, paid], { ...confirmed, on: "2027-01-21" }).open).toEqual([
      ["2027-01-20", "2027-02-08", 240_00],
    ])
  })
})

describe("a bill that was not paid before the next one", () => {
  const old = { statementDate: "2026-11-20", dueDate: "2026-12-08", amount: 2_000_00 } as const
  const checks = [
    check({ ...start, amount: -2_000_00, date: "2026-11-20" }),
    check({ ...start, amount: -5_000_00, date: "2026-12-20" }),
  ]

  it("is on the new one, which is the only one to pay", () => {
    const statements = [statement({ ...old, reopened: true }), statement({ amount: 5_000_00 })]
    const open = (...entries: Entry[]) => shown(entries, { statements, checks }).open
    expect(open()).toEqual([["2026-12-20", "2027-01-08", 5_000_00]])
    expect(open(payment("2026-12-22", 2_500_00))).toEqual([["2026-12-20", "2027-01-08", 2_500_00]])
  })

  it("comes to the same, however the bills are ordered", () => {
    const statements = [statement({ amount: 5_000_00 }), statement({ ...old, reopened: true })]
    expect(shown([], { statements, checks }).open).toEqual([["2026-12-20", "2027-01-08", 5_000_00]])
  })
})

describe("random charges, refunds and payments", () => {
  const some = fc.record({
    kind: fc.constantFrom("out", "back", "move"),
    amount: fc.integer({ min: 1, max: 50_000_00 }),
    day: fc.nat(60),
  })

  it("put every paisa that is owed on exactly one bill", async () => {
    await fc.assert(
      fc.property(fc.array(some, { maxLength: 30 }), (list) => {
        const entries = list.map(({ kind, amount, day }) => {
          const date = addDays("2026-12-02", day)
          return kind === "move" ? payment(date, amount) : charge(date, amount, { kind })
        })
        const owed = list.reduce((sum, one) => sum + (one.kind === "out" ? 1 : -1) * one.amount, 0)
        const { open, next } = shown(entries, { on: "2027-02-01" })
        const billed = open.reduce((sum, bill) => sum + Number(bill[2]), 0)
        expect(billed + next.amount).toBe(Math.max(0, owed))
      }),
    )
  })
})
