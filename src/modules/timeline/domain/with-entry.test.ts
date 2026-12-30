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
import {
  type History,
  item,
  once,
  open,
  salary,
  snapshotOf,
  today,
} from "../../../../tests/fixtures/timeline"
import { type ItemState, type MoneySnapshot, project, safeToSpend, withEntry } from "."
import { cardBills, type Entry } from "@/modules/money/domain"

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
  })

  it("leaves a bill as its statement has it when an old charge belongs to the next one", () => {
    const amount = 3_000_00
    const checked = { accountId: "card", date: "2026-12-20", checkedAt: at(21, 9) } as const
    const known = { accountId: "card", statementDate: "2026-12-20", dueDate: "2027-01-08" } as const
    const billed = snapshotOf(
      history({
        checks: [check(), check({ ...checked, amount: -amount, ofStatement: true })],
        statements: [
          { ...known, amount, confirmed: true, reopened: false, endsOn: null, paidFromId: null },
        ],
      }),
    )
    const late = entry({ accountId: "card", amount: 500_00, date: "2026-12-18", nextBill: true })
    const after = withEntry(billed, { after: late })
    const bill = after.cards[0] && cardBills(after.cards[0], today)
    expect(bill).toMatchObject([{ amount, left: amount }])
    expect(after.accounts.find(({ account }) => account.id === card.id)?.balance).toBe(-3_500_00)
  })
})

describe("what was spent today", () => {
  const spent = (after: Partial<Entry>, from = start) =>
    withEntry(from, { after: { ...lunch, ...after } }).everydayToday
  /** By how much what is left today falls, and by how much safe to spend does. */
  const falls = (after: Partial<Entry>, from = start) => {
    const [before, now] = [from, withEntry(from, { after: { ...lunch, ...after } })].map(
      safeToSpend,
    )
    return [(before?.leftToday ?? 0) - (now?.leftToday ?? 0), (before?.raw ?? 0) - (now?.raw ?? 0)]
  }

  it("is every expense of today that settles no bill, by account", () => {
    expect(spent({})).toEqual({ bank: 240_00 })
    expect(spent({ itemId: "an old one" })).toEqual({})
    expect(spent({ kind: "back" })).toEqual({})
    expect(spent({ kind: "move", toAccountId: "savings" })).toEqual({})
    expect(spent({ date: "2026-12-24" })).toEqual({})
    const twice = withEntry(start, { after: lunch })
    expect(spent({ id: "tea", amount: 10_00 }, twice)).toEqual({ bank: 250_00 })
    expect(spent({ id: "taxi", accountId: "card" }, twice)).toEqual({ bank: 240_00, card: 240_00 })
  })

  it("comes off what is left today, once, whichever account paid", () => {
    expect(falls({})).toEqual([240_00, 240_00])
    expect(falls({ accountId: "card" })).toEqual([240_00, 240_00])
    for (const accountId of ["cash", "ravi", "second-card", "a closed one"]) {
      expect(falls({ accountId })).toEqual([240_00, 0])
    }
  })

  it("does so by a card in credit, as far as the credit goes and beyond", () => {
    const checks = [checked("bank", 40_000_00), checked("card", 500_00)]
    const credit = snapshotOf(history({ accounts: [bank, card], checks }))
    expect(falls({ accountId: "card" }, credit)).toEqual([240_00, 0])
    expect(falls({ accountId: "card", amount: 700_00 }, credit)).toEqual([700_00, 200_00])
  })

  it("does so by a card whose bill waits for the salary", () => {
    const next = { ...settings, cardsPaidFrom: "next" } as const
    expect(falls({ accountId: "card" }, snapshotOf(history({ settings: next })))).toEqual([
      240_00, 0,
    ])
    // Closed on the 26th. Paid before the salary, on the last day before it, and on its day.
    const due = [28, 30, 31].map((dueDay) => {
      const account = { ...card, card: { ...card.card, statementDay: 26, dueDay } }
      const from = snapshotOf(history({ settings: next, accounts: [bank, account] }))
      return falls({ accountId: "card" }, from)
    })
    expect(due).toEqual([
      [240_00, 240_00],
      [240_00, 240_00],
      [240_00, 0],
    ])
  })
})

describe("an entry that pays a bill", () => {
  const rent = once(today, { id: "rent", amount: 12_000_00 })
  const items = open(rent, salary())
  const due = snapshotOf(history({ items }))
  const pays = entry({ ...now, id: "paid", amount: 12_000_00, itemId: "rent" })
  const raw = (snapshot: typeof start) => safeToSpend(snapshot).raw

  it("due today is counted once in the preview, and the figure stays", () => {
    expect(raw(due)).toBe(23_000_00)
    const paid = withEntry(due, { after: pays, due: today })
    expect(raw(paid)).toBe(23_000_00)
    expect(safeToSpend(paid).leftToday).toBe(safeToSpend(due).leftToday)
    expect(paid.items[0]?.settlements).toEqual([
      { itemId: "rent", date: today, result: "paid", transactionId: "paid" },
    ])
  })

  it("stays linked to it after an edit, and opens it again when it is deleted or moved", () => {
    const paid = withEntry(due, { after: pays, due: today })
    const dearer = withEntry(paid, { before: pays, after: { ...pays, amount: 12_500_00 } })
    expect(raw(dearer)).toBe(22_500_00)
    expect(dearer.items).toEqual(paid.items)

    const reopened = [{ itemId: "rent", date: today, result: "reopened", transactionId: null }]
    const deleted = withEntry(paid, { before: pays })
    expect(deleted.items[0]?.settlements).toEqual(reopened)
    expect(raw(deleted)).toBe(23_000_00)
    // As an expense of its own it is on top of the rent.
    const own = withEntry(paid, { before: pays, after: { ...pays, itemId: null } })
    expect(own.items[0]?.settlements).toEqual(reopened)
    expect(raw(own)).toBe(11_000_00)
  })

  it("that is long settled stays so after an edit, and opens again with the date it paid", () => {
    // The snapshot keeps no settlement from so long ago.
    const monthly = item({ id: "rent", rule: { repeats: "month", every: 1, day: 25 } })
    const rent: ItemState = { item: monthly, settlements: [], openFrom: today }
    const states = [rent, ...open(salary())]
    const from = snapshotOf(history({ items: states }))
    const old = entry({ id: "old", itemId: "rent", date: "2026-09-25", amount: 12_000_00 })
    const after = { ...old, amount: 12_500_00 }
    expect(withEntry(from, { before: old, after }).items).toBe(from.items)

    const reopened = [
      { itemId: "rent", date: "2026-09-25", result: "reopened", transactionId: null },
    ]
    const due = "2026-09-25"
    expect(withEntry(from, { before: old, due }).items[0]?.settlements).toEqual(reopened)
    const own = { ...old, itemId: null }
    expect(withEntry(from, { before: old, after: own, due }).items[0]?.settlements).toEqual(
      reopened,
    )
  })

  it("that is long settled opens nothing by the day of what it pays back now", () => {
    const monthly = item({ id: "rent", rule: { repeats: "month", every: 1, day: 25 } })
    const paid = { itemId: "rent", date: today, result: "paid", transactionId: "now" } as const
    const rent: ItemState = { item: monthly, settlements: [paid], openFrom: today }
    const sides = { entryKind: "move", accountId: "bank", toAccountId: "ravi" } as const
    const back = once(today, { ...sides, id: "back", amount: 900_00, paysBack: 900_00 })
    const checks = [checked("bank", 40_000_00), checked("ravi", -900_00)]
    const states = [rent, ...open(back, salary())]
    const from = snapshotOf(history({ accounts: [bank, ravi], checks, items: states }))
    const old = entry({ id: "old", itemId: "rent", date: "2026-09-25", amount: 900_00 })
    const { accountId, toAccountId } = sides
    const after = {
      ...old,
      kind: "move",
      accountId,
      toAccountId,
      date: today,
      itemId: "back",
    } as const
    const said = withEntry(from, { before: old, after, due: today })
    expect(said.items.map(({ settlements }) => settlements)).toEqual([
      [paid],
      [{ itemId: "back", date: today, result: "paid", transactionId: "old" }],
      [],
    ])
  })

  it("takes the place of the payment that the app assumed", () => {
    const guess = { ...pays, id: "guess", assumed: true }
    const assumed = withEntry(due, { after: guess, due: today })
    const real = { ...pays, amount: 11_800_00 }
    const paid = withEntry(assumed, { before: guess, after: real, due: today })
    expect(raw(paid)).toBe(23_200_00)
    expect(paid.items[0]?.settlements).toHaveLength(1)
  })

  it("moves from one bill to another, with the date of the new one", () => {
    const gas = once("2026-12-27", { id: "gas", amount: 900_00 })
    const from = snapshotOf(history({ items: open(rent, gas, salary()) }))
    const paid = withEntry(from, { after: pays, due: today })
    const after = { ...pays, itemId: "gas" }
    expect(() => withEntry(paid, { before: pays, after })).toThrow("date")
    const moved = withEntry(paid, { before: pays, after, due: "2026-12-27" })
    expect(moved.items.map(({ settlements }) => settlements)).toEqual([
      [{ itemId: "rent", date: today, result: "reopened", transactionId: null }],
      [{ itemId: "gas", date: "2026-12-27", result: "paid", transactionId: "paid" }],
      [],
    ])
  })

  it("opens only its own date again", () => {
    const weekly = item({ id: "maid", startsOn: "2026-12-18", rule: { repeats: "week", every: 1 } })
    const first = entry({ ...now, id: "first", itemId: "maid", date: "2026-12-18" })
    const second = entry({ ...now, id: "second", itemId: "maid" })
    const one = withEntry(snapshotOf(history({ items: open(weekly) })), {
      after: first,
      due: "2026-12-18",
    })
    const both = withEntry(one, { after: second, due: today })
    expect(withEntry(both, { before: second }).items[0]?.settlements).toEqual([
      { itemId: "maid", date: "2026-12-18", result: "paid", transactionId: "first" },
      { itemId: "maid", date: today, result: "reopened", transactionId: null },
    ])
  })

  it("has paid nothing while it is dated ahead", () => {
    const ahead = withEntry(due, { after: { ...pays, date: "2026-12-26" }, due: today })
    expect(ahead.items).toBe(due.items)
    expect(raw(ahead)).toBe(raw(due))
  })

  it("is refused without the date that it pays, and for a date that is paid already", () => {
    expect(() => withEntry(due, { after: pays })).toThrow("date")
    const paid = withEntry(due, { after: pays, due: today })
    expect(() => withEntry(paid, { after: { ...pays, id: "again" }, due: today })).toThrow("paid")
  })

  it("or a salary moves payday with it", () => {
    const late = salary({ startsOn: today, rule: { repeats: "month", every: 1, day: 25 } })
    const waiting = snapshotOf(history({ items: open(late) }))
    expect(safeToSpend(waiting).window.covers).toBe("late-income")
    const came = entry({ ...now, kind: "in", amount: 80_000_00, itemId: late.id })
    const after = safeToSpend(withEntry(waiting, { after: came, due: today }))
    expect(after).toMatchObject({ raw: 115_000_00, window: { covers: "until-payday", days: 31 } })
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
    dueDate: fc.constantFrom<DateKey[]>("2027-01-08", "2026-12-23"),
    amount: fc.integer({ min: 0, max: 9_000_00 }),
    confirmed: fc.boolean(),
    reopened: fc.boolean(),
    endsOn: fc.constant(null),
    paidFromId: fc.constant(null),
  })

  /** Neither the days of a card nor what is assumed has an order, and nothing may be left of a day. */
  const sorted = (snapshot: MoneySnapshot): MoneySnapshot => ({
    ...snapshot,
    assumed: snapshot.assumed.toSorted((a, b) => a.id.localeCompare(b.id)),
    cards: snapshot.cards.map((facts) => ({
      ...facts,
      days: facts.days
        .filter(({ change, paid, paidElse }) => change !== 0 || paid !== 0 || paidElse !== 0)
        .toSorted((a, b) => (a.date === b.date ? a.after - b.after : a.date < b.date ? -1 : 1)),
    })),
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
        expect(sorted(withEntry(stored(before), change))).toEqual(sorted(stored(after)))
      }),
      { numRuns: 1000 },
    )
  })
})
