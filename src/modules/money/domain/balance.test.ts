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
} from "../../../../tests/fixtures/money"
import { type Account, balanceOf, type BalanceCheck, type Entry, latestCheck, loanTakes } from "."

const today = "2026-12-25"
const bankAfter = (...entries: Entry[]) => balanceOf(bank, check(), entries, today)

describe("an account checked at ₹5,000 on 20 December at 10:00", () => {
  it.each<[string, Partial<Entry>, number]>([
    ["dated the day after", { date: "2026-12-21" }, 4_800_00],
    ["dated the same day, typed later", { date: "2026-12-20", enteredAt: at(20, 11) }, 4_800_00],
    ["dated the same day, typed earlier", { date: "2026-12-20", enteredAt: at(20, 9) }, 5_000_00],
    ["typed at the moment of the check", { date: "2026-12-20", enteredAt: at(20, 10) }, 5_000_00],
    [
      "dated the day before, typed two days later",
      { date: "2026-12-19", enteredAt: at(22, 9) },
      5_000_00,
    ],
    [
      "typed later, but from before the check",
      { date: "2026-12-20", enteredAt: at(20, 11), beforeCheck: true },
      5_000_00,
    ],
    [
      "from before a check of another day",
      { date: "2026-12-21", enteredAt: at(21, 9), beforeCheck: true },
      4_800_00,
    ],
  ])("an expense of ₹200 %s", (_name, change, expected) => {
    expect(bankAfter(entry(change))).toBe(expected)
  })

  it("an entry with yesterday's date after a check made this morning changes nothing", () => {
    const yesterday = entry({ date: "2026-12-19", enteredAt: at(20, 11) })
    expect(balanceOf(bank, check(), [yesterday], "2026-12-20")).toBe(5_000_00)
  })

  it("income and a refund raise it", () => {
    expect(bankAfter(entry({ kind: "in" }), entry({ kind: "back", amount: 50_00 }))).toBe(5_250_00)
  })

  it("what belongs to other accounts changes nothing", () => {
    expect(bankAfter(entry({ accountId: "cash" }))).toBe(5_000_00)
  })

  it("an entry that is dated ahead waits for its day", () => {
    const ahead = entry({ date: "2026-12-26" })
    expect(balanceOf(bank, check(), [ahead], today)).toBe(5_000_00)
    expect(balanceOf(bank, check(), [ahead], "2026-12-26")).toBe(4_800_00)
  })

  it("refuses the check of another account", () => {
    expect(() => balanceOf(cash, check(), [], today)).toThrow("another account")
  })
})

describe("a transfer of ₹500 between two accounts checked on the same day", () => {
  const cashCheck = check({ accountId: "cash", amount: 300_00 })
  const withdrawal = (flags: Partial<Entry>) =>
    entry({
      kind: "move",
      toAccountId: "cash",
      amount: 500_00,
      date: "2026-12-20",
      enteredAt: at(20, 11),
      ...flags,
    })

  it.each([
    [{}, 4_500_00, 800_00],
    [{ beforeCheck: true }, 5_000_00, 800_00],
    [{ toBeforeCheck: true }, 4_500_00, 300_00],
    [{ beforeCheck: true, toBeforeCheck: true }, 5_000_00, 300_00],
  ])("with %o", (flags, inBank, inCash) => {
    const entries = [withdrawal(flags)]
    expect(balanceOf(bank, check(), entries, today)).toBe(inBank)
    expect(balanceOf(cash, cashCheck, entries, today)).toBe(inCash)
  })
})

describe("a card entry moved to the next bill", () => {
  // The statement of 20 December said ₹3,000, and it was entered two days later.
  const statement = check({
    accountId: "card",
    amount: -3_000_00,
    checkedAt: at(22, 9),
    ofStatement: true,
  })
  const late = entry({ accountId: "card", amount: 240_00, date: "2026-12-18", nextBill: true })
  const owedAfter = (last: BalanceCheck, change: Partial<Entry> = {}) =>
    balanceOf(card, last, [{ ...late, ...change }], "2027-01-25")

  it("counts after that statement's check", () => {
    expect(owedAfter(statement)).toBe(-3_240_00)
    expect(owedAfter(statement, { date: "2026-12-20" })).toBe(-3_240_00)
    expect(owedAfter(statement, { nextBill: false })).toBe(-3_000_00)
  })

  it("no longer counts after a later check of the card", () => {
    const later = check({ accountId: "card", amount: -3_300_00, date: "2026-12-22" })
    expect(owedAfter(later)).toBe(-3_300_00)
  })

  it("no longer counts after the next statement, which held it", () => {
    const next = { ...statement, date: "2027-01-20", checkedAt: at(53, 9) } as const
    expect(owedAfter(next)).toBe(-3_000_00)
    // Dated on the statement day itself, a month before the next one to the day.
    expect(owedAfter(next, { date: "2026-12-20" })).toBe(-3_000_00)
  })

  it("moves only the card's own side of a transfer", () => {
    const paid = { kind: "move", accountId: "bank", toAccountId: "card" } as const
    expect(owedAfter(statement, paid)).toBe(-3_000_00)
  })
})

describe("the latest check", () => {
  it("is the one of the latest day, and on one day the one made last", () => {
    const morning = check({ amount: 1 })
    const evening = check({ amount: 2, checkedAt: at(20, 19) })
    // A statement's check is about its statement day, however late it is entered.
    const statement = check({ amount: 3, date: "2026-12-05", checkedAt: at(24, 9) })
    expect(latestCheck([evening, morning, statement])?.amount).toBe(2)
    expect(latestCheck([statement, morning, evening])?.amount).toBe(2)
    expect(latestCheck([])).toBeNull()
  })
})

describe("random entries, then edits, deletes and undos", () => {
  const accounts: readonly Account[] = [bank, cash, savings, card, ravi]
  const ids = accounts.map(({ id }) => id)
  const day = fc.integer({ min: 15, max: 25 })
  const dateOf = (number: number) => `2026-12-${number}` as DateKey
  const moment = fc.record({ day, hour: fc.integer({ min: 0, max: 23 }) })

  const anyEntry = fc
    .record({
      kind: fc.constantFrom("out", "in", "back", "move"),
      sides: fc.uniqueArray(fc.constantFrom(...ids), { minLength: 2, maxLength: 2 }),
      amount: fc.integer({ min: 1, max: 1_00_00_000_00 }),
      day,
      typed: moment,
      beforeCheck: fc.boolean(),
      toBeforeCheck: fc.boolean(),
    })
    .map(({ sides: [from = "", to = ""], day, typed, ...rest }) =>
      entry({
        ...rest,
        accountId: from,
        toAccountId: rest.kind === "move" ? to : null,
        date: dateOf(day),
        enteredAt: at(typed.day, typed.hour),
      }),
    )
  const anyCheck = (accountId: string) =>
    fc
      .record({ amount: fc.integer({ min: -1_00_000_00, max: 1_00_000_00 }), when: moment })
      .map(({ amount, when }) =>
        check({ accountId, amount, date: dateOf(when.day), checkedAt: at(when.day, when.hour) }),
      )
  const anyStep = fc.oneof(
    { weight: 4, arbitrary: fc.record({ do: fc.constant("add"), entry: anyEntry }) },
    { weight: 2, arbitrary: fc.record({ do: fc.constant("edit"), entry: anyEntry, at: fc.nat() }) },
    { weight: 1, arbitrary: fc.record({ do: fc.constant("remove"), at: fc.nat() }) },
    { weight: 2, arbitrary: fc.record({ do: fc.constant("undo") }) },
  )

  /** What the spec says about one side of an entry, written without the code under test. */
  const changeOf = (entry: Entry, { accountId, date, checkedAt }: BalanceCheck) => {
    const leaves = entry.accountId === accountId
    if (!leaves && entry.toAccountId !== accountId) return 0
    const known = leaves ? entry.beforeCheck : entry.toBeforeCheck
    if (entry.date < date) return 0
    if (entry.date === date && (known || entry.enteredAt <= checkedAt)) return 0
    const falls = leaves && (entry.kind === "out" || entry.kind === "move")
    return falls ? -entry.amount : entry.amount
  }

  const world = fc.record({
    checks: fc.tuple(...ids.map(anyCheck)),
    steps: fc.array(anyStep, { maxLength: 40 }),
    places: fc.array(fc.nat(), { minLength: 40, maxLength: 40 }),
  })

  it("leave every account at its last check plus its entries, in any order", async () => {
    await fc.assert(
      fc.property(world, ({ checks, steps, places }) => {
        let entries: readonly Entry[] = []
        const past: (typeof entries)[] = []
        // Kept up to date by each step, the way a bank would do it.
        const running = checks.map(({ amount }) => amount)
        const change = (next: readonly Entry[]) => {
          checks.forEach((check, index) => {
            const gone = entries.filter((entry) => !next.includes(entry))
            const come = next.filter((entry) => !entries.includes(entry))
            for (const entry of come)
              running[index] = (running[index] ?? 0) + changeOf(entry, check)
            for (const entry of gone)
              running[index] = (running[index] ?? 0) - changeOf(entry, check)
          })
          entries = next
        }
        for (const step of steps) {
          if (step.do === "undo") {
            const before = past.pop()
            if (before) change(before)
            continue
          }
          past.push(entries)
          if (step.do === "add") change([...entries, step.entry])
          else {
            const chosen = step.at % Math.max(1, entries.length)
            const rest = entries.filter((_, index) => index !== chosen)
            const edited = step.do === "edit" && entries.length > 0 ? [step.entry] : []
            change([...rest, ...edited])
          }
        }

        const mixed = entries
          .map((entry, index) => ({ entry, place: places[index] ?? 0 }))
          .sort((a, b) => a.place - b.place)
          .map(({ entry }) => entry)
        const found = (list: readonly Entry[]) =>
          accounts.map((account, index) =>
            balanceOf(account, checks[index] ?? check(), list, "2026-12-25"),
          )
        expect(found(entries)).toEqual(running)
        expect(found(mixed)).toEqual(running)
      }),
    )
  })
})

describe("what a loan takes of a payment", () => {
  const lent = check({
    accountId: "loan",
    amount: -500_00,
    date: "2026-12-05",
    checkedAt: at(5, 10),
  })
  const paid = (date: DateKey, amount: number) =>
    entry({ kind: "move", toAccountId: "loan", id: `${date} ${amount}`, date, amount })
  const takes = (payment: Entry, entries: Entry[] = []) =>
    loanTakes({ account: loan, check: lent, entries }, payment, "2027-01-09")

  it("is what was owed on the day, with the interest of that day", () => {
    expect(takes(paid("2027-01-04", 2_000_00))).toBe(500_00)
    expect(takes(paid("2027-01-05", 2_000_00))).toBe(505_00)
    expect(takes(paid("2027-01-05", 100_00))).toBe(100_00)
    expect(takes(paid("2027-01-04", 2_000_00), [paid("2027-01-07", 505_00)])).toBe(0)
  })

  it("is nothing of what was borrowed after it", () => {
    const more = entry({
      ...{ kind: "move", accountId: "loan", toAccountId: "bank", amount: 500_00 },
      date: "2027-01-04",
    })
    expect(takes(paid("2027-01-03", 1_000_00), [more])).toBe(500_00)
    expect(takes(paid("2027-01-04", 2_000_00), [more])).toBe(1_000_00)
    const cleared = [paid("2027-01-03", 500_00), more]
    expect(takes(paid("2027-01-03", 100_00), cleared)).toBe(0)
  })

  it("is all of one that the last check has in it already", () => {
    expect(takes(paid("2026-12-04", 2_000_00))).toBe(2_000_00)
    const over = { ...lent, amount: 5_00 }
    const state = { account: loan, check: over, entries: [] }
    expect(loanTakes(state, paid("2026-12-04", 2_000_00), "2027-01-09")).toBe(2_000_00)
  })

  it("is the most that is never too much on any day since, whatever moved when", async () => {
    const day = fc.integer({ min: 0, max: 90 }).map((days) => addDays("2026-12-05", days))
    const move = fc.record({ date: day, amount: fc.integer({ min: 1, max: 400_00 }) })
    const moves = fc.array(fc.record({ move, isDraw: fc.boolean() }), { maxLength: 5 })
    await fc.assert(
      fc.property(moves, day, move, (moves, on, { amount }) => {
        const entries = moves.map(({ move, isDraw }, index) => ({
          ...paid(move.date, move.amount),
          ...(isDraw && { accountId: "loan", toAccountId: "bank" }),
          id: `${index}`,
        }))
        const [state, today] = [{ account: loan, check: lent, entries }, addDays("2026-12-05", 90)]
        const most = (amount: number) => {
          const all = [...entries, paid(on, amount)]
          let highest = Number.NEGATIVE_INFINITY
          for (let day = on; day <= today; day = addDays(day, 1))
            highest = Math.max(highest, balanceOf(loan, lent, all, day))
          return highest
        }
        const taken = loanTakes(state, paid(on, amount), today)
        if (taken > 0) expect(most(taken)).toBeLessThanOrEqual(0)
        if (taken < amount) expect(most(taken + 1)).toBeGreaterThan(0)
      }),
    )
  })
})
