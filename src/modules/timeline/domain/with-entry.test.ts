import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { addDays, type DateKey } from "@/shared/date"
import {
  at,
  bank,
  card,
  cash,
  check,
  entry,
  loan,
  ravi,
  savings,
  secondBank,
  secondCard,
} from "../../../../tests/fixtures/money"
import { type History, open, salary, snapshotOf, today } from "../../../../tests/fixtures/timeline"
import { project, safeToSpend, withEntry } from "."
import type { Entry } from "@/modules/money/domain"

const settings = { cushion: 10_000_00, cardsPaidFrom: "now", monthStart: "payday" } as const
const offCard = { ...secondCard, card: { ...secondCard.card, paidFromId: "savings" } }
const accounts = [bank, secondBank, { ...cash, counts: false }, savings, card, offCard, loan, ravi]
const checked = (accountId: string, amount: number, date: DateKey = "2026-12-01") =>
  check({ accountId, amount, date, checkedAt: at(1, 10) })
const history = (change: Partial<History> = {}): History => ({
  accounts,
  checks: [
    checked("bank", 40_000_00),
    checked("second", 5_000_00),
    checked("cash", 800_00),
    checked("savings", 90_000_00),
    checked("card", 0),
    checked("second-card", 0),
    checked("loan", -50_000_00),
    checked("ravi", 0),
  ],
  entries: [],
  statements: [],
  items: open(salary()),
  settings,
  ...change,
})
const start = snapshotOf(history())
const now = { date: today, enteredAt: at(25, 12) } as const
const lunch = entry({ ...now, id: "lunch", amount: 240_00 })

describe("a snapshot with an entry added", () => {
  const raw = (after: Entry, from = start) => safeToSpend(withEntry(from, { after })).raw
  // 45,000 in two banks less the cushion.
  const before = 35_000_00

  it("lowers safe to spend by lunch, paid from the bank or by card", () => {
    expect(safeToSpend(start).raw).toBe(before)
    expect(raw(lunch)).toBe(before - 240_00)
    expect(raw({ ...lunch, accountId: "card" })).toBe(before - 240_00)
    expect(raw({ ...lunch, accountId: "cash" })).toBe(before)
  })

  it("stays the same when it only says what a check included already", () => {
    const morning = { ...lunch, date: "2026-11-30" } as const
    expect(withEntry(start, { after: morning })).toEqual(start)
  })

  it("stays the same for an entry with a date ahead, until its day comes", () => {
    expect(withEntry(start, { after: { ...lunch, date: "2026-12-26" } })).toEqual(start)
  })

  it("shows the effect of a change, not of adding it again", () => {
    const with240 = withEntry(start, { after: lunch })
    const with300 = withEntry(with240, { before: lunch, after: { ...lunch, amount: 300_00 } })
    expect(safeToSpend(with300).raw).toBe(before - 300_00)
    expect(withEntry(with240, { before: lunch })).toEqual(start)
    expect(withEntry(start, {})).toEqual(start)
  })

  it("does not touch the snapshot it was given", () => {
    const copy = structuredClone(start)
    withEntry(start, { after: lunch })
    expect(start).toEqual(copy)
  })

  it("lowers what is left on a card's bill by a payment, and raises a bill by an old charge", () => {
    const shoes = entry({ id: "shoes", accountId: "card", amount: 3_000_00, date: "2026-12-10" })
    const billed = snapshotOf(history({ entries: [shoes] }))
    const due = (snapshot: typeof start) =>
      project(snapshot).find(({ date }) => date === "2027-01-08")?.movements[0]?.amount
    expect(due(billed)).toBe(3_000_00)

    const part = { ...now, kind: "move", toAccountId: "card", amount: 1_000_00 } as const
    expect(due(withEntry(billed, { after: entry(part) }))).toBe(2_000_00)
    const forgotten = entry({ accountId: "card", amount: 500_00, date: "2026-12-18" })
    expect(due(withEntry(billed, { after: forgotten }))).toBe(3_500_00)
    expect(due(withEntry(billed, { after: { ...forgotten, date: "2026-12-21" } }))).toBe(3_000_00)
    expect(due(withEntry(billed, { after: { ...forgotten, nextBill: true } }))).toBe(3_000_00)
  })
})

describe("what was spent today", () => {
  const spent = (after: Partial<Entry>, from = start) => {
    const { everydayToday, loweredToday } = withEntry(from, { after: { ...lunch, ...after } })
    return [everydayToday, loweredToday]
  }

  it("is every expense of today that settles no bill", () => {
    expect(spent({})).toEqual([240_00, 240_00])
    expect(spent({ itemId: "rent" })).toEqual([0, 0])
    expect(spent({ kind: "back" })).toEqual([0, 0])
    expect(spent({ kind: "move", toAccountId: "savings" })).toEqual([0, 0])
    expect(spent({ date: "2026-12-24" })).toEqual([0, 0])
  })

  it("did not lower safe to spend when the account does not count", () => {
    expect(spent({ accountId: "cash" })).toEqual([240_00, 0])
    expect(spent({ accountId: "ravi" })).toEqual([240_00, 0])
    expect(spent({ accountId: "second-card" })).toEqual([240_00, 0])
    expect(spent({ accountId: "a closed one" })).toEqual([240_00, 0])
  })

  it("did not either on a card whose bill waits for the salary", () => {
    const next = { ...settings, cardsPaidFrom: "next" } as const
    expect(spent({ accountId: "card" })).toEqual([240_00, 240_00])
    expect(spent({ accountId: "card" }, snapshotOf(history({ settings: next })))).toEqual([
      240_00, 0,
    ])
    // Closed on the 26th and paid on the 28th, before the salary.
    const quick = { ...card, card: { ...card.card, statementDay: 26, dueDay: 28 } }
    const early = snapshotOf(history({ settings: next, accounts: [bank, quick] }))
    expect(spent({ accountId: "card" }, early)).toEqual([240_00, 240_00])
    // Paid on the last day before the salary, and on the day of the salary.
    const [last, payday] = [30, 31].map((dueDay) => {
      const account = { ...card, card: { ...card.card, statementDay: 26, dueDay } }
      return snapshotOf(history({ settings: next, accounts: [bank, account] }))
    })
    expect(spent({ accountId: "card" }, last)).toEqual([240_00, 240_00])
    expect(spent({ accountId: "card" }, payday)).toEqual([240_00, 0])
  })
})

describe("the preview of any change", () => {
  const ids = accounts.map(({ id }) => id)
  const when = fc.record({ back: fc.nat(40), hour: fc.integer({ min: 0, max: 23 }) })
  const anyEntry = (id: string) =>
    fc
      .record({
        kind: fc.constantFrom("out", "in", "back", "move"),
        sides: fc.uniqueArray(fc.constantFrom(...ids), { minLength: 2, maxLength: 2 }),
        amount: fc.integer({ min: 1, max: 9_000_00 }),
        // Below zero for a day to come.
        day: fc.oneof(fc.integer({ min: -5, max: 40 }), fc.constantFrom(0, 5, 20)),
        typed: when,
        beforeCheck: fc.boolean(),
        toBeforeCheck: fc.boolean(),
        nextBill: fc.boolean(),
        itemId: fc.constantFrom("rent", null, null),
      })
      .map(({ sides: [from = "", to = ""], day, typed, ...rest }) =>
        entry({
          ...rest,
          id,
          accountId: from,
          toAccountId: rest.kind === "move" ? to : null,
          date: addDays(today, -day),
          enteredAt: at(25 - typed.back, typed.hour),
        }),
      )
  const anyChecks = fc.tuple(
    ...ids.map((accountId) =>
      fc
        .array(
          fc.record({ amount: fc.integer({ min: -9_000_00, max: 9_000_00 }), when, own: when }),
          { minLength: 1, maxLength: 3 },
        )
        .map((checks) =>
          checks.map(({ amount, when, own }) =>
            check({
              accountId,
              amount,
              date: addDays(today, -when.back),
              checkedAt: at(25 - when.back, own.hour),
              ofStatement: accountId === card.id && when.back === 5,
            }),
          ),
        ),
    ),
  )
  const anyStatement = fc.record({
    accountId: fc.constant("card"),
    statementDate: fc.constantFrom<DateKey[]>("2026-12-20", "2026-11-20"),
    dueDate: fc.constant<DateKey>("2027-01-08"),
    amount: fc.integer({ min: 0, max: 9_000_00 }),
    confirmed: fc.boolean(),
    reopened: fc.constant(false),
  })

  it("equals the snapshot after it is stored", async () => {
    const case_ = fc.record({
      checks: anyChecks,
      others: fc.array(anyEntry("other"), { maxLength: 6 }),
      before: fc.option(anyEntry("changed")),
      after: fc.option(anyEntry("changed")),
      statements: fc.uniqueArray(anyStatement, {
        maxLength: 2,
        selector: ({ statementDate }) => statementDate,
      }),
      cardsPaidFrom: fc.constantFrom("now", "next"),
    })
    await fc.assert(
      fc.property(case_, ({ checks, others, before, after, statements, cardsPaidFrom }) => {
        const stored = (changed: Entry | null) =>
          snapshotOf(
            history({
              checks: checks.flat(),
              entries: changed === null ? others : [...others, changed],
              statements,
              settings: { ...settings, cardsPaidFrom },
            }),
          )
        const change = { ...(before && { before }), ...(after && { after }) }
        expect(withEntry(stored(before), change)).toEqual(stored(after))
      }),
      { numRuns: 1000 },
    )
  })
})
