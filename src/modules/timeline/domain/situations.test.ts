import { describe, expect, it } from "vitest"
import type { BalanceCheck, Entry } from "@/modules/money/domain"
import { at, bank, cash, check, entry, secondBank } from "../../../../tests/fixtures/money"
import {
  type History,
  holds,
  item,
  once,
  open,
  salary,
  snapshot,
  snapshotOf,
  today,
} from "../../../../tests/fixtures/timeline"
import { type Item, type ItemState, safeToSpend, type Settlement, withEntry } from "."

/** ₹30,000 read from the main bank at 10:00 today, before a salary on 31 December. */
const read = check({ amount: 30_000_00, date: today, checkedAt: at(25, 10) })
const history = (change: Partial<History> = {}): History => ({
  accounts: [bank],
  checks: [read],
  entries: [],
  statements: [],
  items: open(salary()),
  settings: { cushion: 10_000_00, cardsPaidFrom: "now", monthStart: "payday" },
  ...change,
})
const safe = (change?: Partial<History>) => safeToSpend(snapshotOf(history(change)))

const settled = (item: Item, date: Settlement["date"], result: Settlement["result"]): ItemState => {
  return { item, settlements: [{ itemId: item.id, date, result, transactionId: "paid" }] }
}
const rent = once("2026-12-24", { id: "rent", amount: 12_000_00 })
const rentPaid = entry({ id: "paid", amount: 12_000_00, date: "2026-12-24", itemId: "rent" })

// Situations that spec section 7 names and that need several rules at once.

describe("going under the cushion", () => {
  it("shows ₹0 and what is missing, although the balance never goes below zero", () => {
    const bill = once("2026-12-28", { amount: 21_000_00 })
    expect(safe({ items: open(bill, salary()) })).toMatchObject({
      amount: 0,
      lowest: { date: "2026-12-28", amount: 9_000_00 },
      short: { amount: 1_000_00, date: "2026-12-28", because: "balance" },
    })
  })
})

describe("a balance check with an unticked bill", () => {
  it("has the bill still to come, today, while one that stays ticked is in the figure already", () => {
    const assumed = { ...rentPaid, assumed: true }
    const ticked = { items: [settled(rent, "2026-12-24", "paid"), ...open(salary())] }
    expect(safe({ ...ticked, entries: [assumed] }).amount).toBe(20_000_00)
    const unticked = { items: [settled(rent, "2026-12-24", "reopened"), ...open(salary())] }
    expect(safe({ ...unticked, entries: [] }).amount).toBe(8_000_00)
  })
})

describe("a salary due today and confirmed after a check", () => {
  const due = salary({ startsOn: today, rule: { repeats: "month", every: 1, day: 25 } })
  const came = (change: Partial<Entry>) => {
    const pay = entry({ id: "paid", kind: "in", amount: 80_000_00, date: today, itemId: due.id })
    return safe({
      items: [settled(due, today, "paid")],
      entries: [{ ...pay, enteredAt: at(25, 11), ...change }],
    })
  }

  it("adds to the figure that was read, unless the figure held it already", () => {
    expect(safe({ items: open(due) }).amount).toBe(20_000_00)
    expect(came({}).amount).toBe(100_000_00)
    expect(came({ beforeCheck: true }).amount).toBe(20_000_00)
  })
})

describe("an account switched off", () => {
  const off = { ...secondBank, counts: false }
  const accounts = [holds(bank, 30_000_00), holds(off, 50_000_00)]

  it("is no part of safe to spend, and what goes there lowers it", () => {
    const before = snapshot({ accounts })
    expect(safeToSpend(before).amount).toBe(20_000_00)
    const after = entry({ kind: "move", toAccountId: off.id, amount: 5_000_00, date: today })
    const moved = withEntry(before, { after: { ...after, enteredAt: at(25, 12) } })
    expect(safeToSpend(moved).amount).toBe(15_000_00)
  })

  it("pays its own bills without lowering it", () => {
    const items = open(item({ accountId: off.id, startsOn: "2026-12-28" }))
    expect(safeToSpend(snapshot({ accounts, items })).amount).toBe(20_000_00)
  })
})

describe("a missed withdrawal found at a bank check", () => {
  it("dated the day before the check, fills the cash and is not taken off the bank twice", () => {
    const wallet = check({ accountId: "cash", amount: 500_00, date: "2026-12-01" })
    const checks: BalanceCheck[] = [read, wallet]
    const lunch = entry({ id: "lunch", accountId: "cash", amount: 1_200_00, date: "2026-12-22" })
    const missed = entry({
      id: "missed",
      kind: "move",
      toAccountId: "cash",
      amount: 1_000_00,
      date: "2026-12-24",
      enteredAt: at(25, 11),
    })
    const balances = (entries: Entry[]) =>
      snapshotOf(history({ accounts: [bank, cash], checks, entries })).accounts.map(
        ({ balance }) => balance,
      )
    expect(balances([lunch])).toEqual([30_000_00, -700_00])
    expect(balances([lunch, missed])).toEqual([30_000_00, 300_00])
  })
})

describe("deleting an entry that settled a bill", () => {
  it("brings the bill back, and the figure stays as it was", () => {
    const payment: Entry = { ...rentPaid, date: today, enteredAt: at(25, 11) }
    const bill: Item = { ...rent, startsOn: today }
    const paid = history({
      items: [settled(bill, today, "paid"), ...open(salary())],
      entries: [payment],
    })
    const deleted = withEntry(snapshotOf(paid), { before: payment })
    const reopened = {
      itemId: bill.id,
      date: today,
      result: "reopened",
      transactionId: null,
    } as const
    const items = [{ item: bill, settlements: [reopened] }, ...open(salary())]
    expect(deleted).toEqual(snapshotOf(history({ items })))
    expect(safeToSpend(deleted).amount).toBe(8_000_00)
    expect(safeToSpend(snapshotOf(paid)).amount).toBe(8_000_00)
  })
})
