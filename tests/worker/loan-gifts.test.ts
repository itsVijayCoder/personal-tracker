import { env } from "cloudflare:workers"
import { describe, expect, it, vi } from "vitest"
import { withPaid } from "../../src/modules/entry/domain/offers"
import { billsAsked, billOn, type Entry, type EntryInput } from "../../src/modules/money/domain"
import { type MoneySnapshot, project, safeToSpend } from "../../src/modules/timeline/domain"
import type { DateKey } from "../../src/shared/date"
import { newId } from "../../src/shared/id"
import {
  accountRow,
  cardRow,
  checkRow,
  idOf,
  itemRow,
  personRow,
  settlementRow,
  startCategories,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { checkFor } from "../helpers/check-balance"
import type { MoneyApp } from "../memory/money-app"
import type { Start } from "../memory/world"
import { moneyWorlds } from "./money-worlds"

/*
 * Christmas Day 2026. On the 24th ₹1,000 paid all of a loan, and ₹300 more found nothing to pay. For
 * the same day ₹200 were planned from the loan to a card, and the app asks about them, as the last
 * bill of the card was just taken as paid. The days ahead have the ₹300 as over, and the next payment
 * of the loan as what pays the ₹200 back. An answer changes nothing about that, whatever day it says.
 */

const [bank, savings, loan, card] = ["Main bank", "Savings", "Bike loan", "Everyday card"].map(
  idOf,
) as [string, string, string, string]
const day: DateKey = "2026-12-24"
const today: DateKey = "2026-12-25"
const transfer = (name: string, from: string, to: string, amount: number, startsOn = day) =>
  itemRow(name, {
    ...{ entryKind: "move", label: "move", accountId: idOf(from), toAccountId: idOf(to) },
    ...{ amount, startsOn, rule: { repeats: "once" } },
  })
const gift = transfer("From the loan", "Bike loan", "Everyday card", 200_00)
const all = transfer("Payment A", "Main bank", "Bike loan", 1_000_00)
const more = (from: string) => transfer("Payment B", from, "Bike loan", 300_00)

const startOf = (from: string, next: DateKey, others: Start["items"] = []): Start => {
  const look = { date: "2026-12-20", checkedAt: 1 } as const
  return {
    ...{ accountTypes: startTypes, categories: startCategories },
    accounts: [
      accountRow("Main bank"),
      accountRow("Savings", { position: 1, typeId: typeOf("Savings").id }),
      accountRow("Bike loan", { position: 2, typeId: typeOf("Loan").id }),
      cardRow("Everyday card", { position: 3, statementDay: 1, dueDay: 18, paidFromId: savings }),
      personRow("Ravi"),
    ],
    balanceChecks: [
      checkRow("Main bank", 9_000_00, look),
      checkRow("Savings", 9_000_00, look),
      checkRow("Bike loan", -1_000_00, look),
      checkRow("Everyday card", -200_00, { date: "2026-11-15", checkedAt: 1 }),
      checkRow("Ravi", 300_00, look),
    ],
    items: [
      ...[all, gift, more(from), ...others],
      itemRow("Loan payment", {
        ...{ entryKind: "move", label: "loan", rateBps: 0, startsOn: next },
        ...{ accountId: bank, toAccountId: loan, amount: 500_00 },
      }),
    ],
  }
}

/** Safe to spend with payday before the next payment of the loan and after it, and the days ahead. */
const said = (snapshot: MoneySnapshot) => {
  const safe = (payday: DateKey) =>
    safeToSpend({ ...snapshot, mainIncome: { payday, late: null } }).raw
  return {
    ...{ tomorrow: safe("2026-12-26"), before: safe("2027-01-02"), after: safe("2027-01-20") },
    days: project(snapshot, 60).map(({ balance }) => balance),
  }
}
const says = async (app: MoneyApp) => said(await app.snapshot())

/** What the Add screen sends when the transfer was made, before it says which bill it pays. */
const given = (change: Partial<EntryInput> = {}): EntryInput => ({
  ...{ id: newId(), version: 0, kind: "move", accountId: loan, toAccountId: card },
  ...{ amount: 200_00, date: day, note: "", categoryId: null },
  ...{ beforeCheck: false, toBeforeCheck: false, ...change },
})
const typed = (app: MoneyApp, input: EntryInput): Entry => ({
  ...{ ...input, enteredAt: app.clock.now, itemId: null, goalId: null },
  ...{ assumed: false, nextBill: false, notForBill: false },
})
const answer = (app: MoneyApp, entry: EntryInput) =>
  app.settle({ itemId: gift.id, date: day, result: "paid", entry })

const openedOn = async (open: (start: Start) => Promise<MoneyApp>, start: Start) => {
  const app = await open(start)
  app.clock.today = today
  app.clock.now = Date.parse(`${today}T06:30:00Z`)
  return app
}

describe.each(moneyWorlds)("what a loan gave, once somebody says so, in %s", (_, open) => {
  const cases = ["Savings", "Main bank"].flatMap((from) =>
    (["2027-01-05", "2027-06-05"] as const).flatMap((next) =>
      [day, today].flatMap((on) =>
        ["this bill", "not for the bill"].map((bill) => ({ from, next, on, bill })),
      ),
    ),
  )
  it.each(cases)(
    "leaves all figures as they were: ₹300 from $from, the next payment on $next, made on $on, $bill",
    async ({ from, next, on, bill }) => {
      const app = await openedOn(open, startOf(from, next))
      await app.assumeBills()
      const snapshot = await app.snapshot()
      const before = said(snapshot)
      const facts = snapshot.cards.find(({ accountId }) => accountId === card)
      if (facts === undefined) throw new Error("no card")
      const input = given({ date: on })
      const asked = billsAsked(facts, typed(app, input), today)
      const own = bill === "this bill" ? billOn(facts.bills, on)?.statementDate : null
      const saved = await answer(app, { ...input, ...(asked.length > 0 && { paysBill: own }) })
      expect(await says(app)).toEqual(before)
      await app.assumeBills()
      expect(await says(app)).toEqual(before)
      await app.undo(saved)
      expect(await says(app)).toEqual(before)
      // Said not to have been made, it can only leave more.
      await app.settle({ itemId: gift.id, date: day, result: "skipped" })
      const skipped = await says(app)
      expect(skipped.after).toBeGreaterThanOrEqual(before.after)
      expect(skipped.days.every((one, at) => one >= (before.days[at] ?? 0))).toBe(true)
    },
  )

  it("is the same before the job has run, also for a payment that took a part", async () => {
    // Of the ₹1,500 the loan took ₹1,000.
    const part = { ...all, amount: 1_500_00 }
    const start = startOf("Main bank", "2027-06-05")
    const items = start.items?.map((one) => (one.id === all.id ? part : one)) ?? []
    const waits = settlementRow("From the loan", day, { result: "reopened" })
    const app = await openedOn(open, { ...start, items, settlements: [waits] })
    const before = await says(app)
    const saved = await answer(app, given({ paysBill: "2026-12-01" }))
    expect(await says(app)).toEqual(before)
    await app.assumeBills()
    expect(await says(app)).toEqual(before)
    await app.undo(saved)
    await app.assumeBills()
    expect(await says(app)).toEqual(before)
  })

  it("wakes no payment that somebody had opened again", async () => {
    const waits = settlementRow("Payment B", day, { result: "reopened" })
    const start = startOf("Main bank", "2027-06-05")
    const app = await openedOn(open, { ...start, settlements: [waits] })
    await app.assumeBills()
    const before = await says(app)
    await answer(app, given({ paysBill: "2026-12-01" }))
    expect(await says(app)).toEqual(before)
  })

  it("is the same in a balance check of the account that has it", async () => {
    const start = startOf("Main bank", "2027-06-05")
    const toSavings = { ...gift, toAccountId: savings }
    const items = start.items?.map((one) => (one.id === gift.id ? toSavings : one)) ?? []
    const settlements = ["From the loan", "Payment B"].map((name) =>
      settlementRow(name, day, { result: "reopened" }),
    )
    const app = await openedOn(open, { ...start, items, settlements })
    await app.assumeBills()
    const snapshot = await app.snapshot()
    const amount = 9_200_00
    const answers = { "From the loan": true, "Everyday card": true }
    await app.checkBalance(checkFor(snapshot, { accountId: savings, amount }, { answers }))
    expect(await says(app)).toEqual(said(snapshot))
  })

  it("stays so once the entry has another day, or is deleted", async () => {
    const app = await openedOn(open, startOf("Main bank", "2027-06-05"))
    await app.assumeBills()
    const before = await says(app)
    const entry = given({ paysBill: "2026-12-01", date: today })
    await answer(app, entry)
    await answer(app, { ...entry, version: 1, date: day })
    expect(await says(app)).toEqual(before)
    await app.removeEntry({ id: entry.id, version: 2, bill: "reopened" })
    expect(await says(app)).toEqual(before)
  })

  it("does not store a payment that another device still shows, once it was closed", async () => {
    const app = await openedOn(open, startOf("Main bank", "2027-06-05"))
    await app.assumeBills()
    await answer(app, given({ paysBill: "2026-12-01" }))
    const before = await says(app)
    const late = app.settle({ itemId: idOf("Payment B"), date: day, result: "paid" })
    await expect(late).rejects.toThrow("This one was skipped, so it does not come back.")
    expect(await says(app)).toEqual(before)
  })

  it("is the same for what is to pay Ravi back, also before the job has run", async () => {
    // The loan took ₹1,000 of the first, and nothing of the second.
    const start = startOf("Main bank", "2027-06-05")
    const accounts = start.accounts ?? []
    const others = start.items?.filter(({ id }) => id !== gift.id && id !== all.id) ?? []
    const back = { ...transfer("Back to Ravi", "Bike loan", "Ravi", 200_00), since: 1 }
    const items = [...others, { ...all, amount: 1_500_00 }, back]
    const checks = start.balanceChecks?.map((one) =>
      one.accountId === idOf("Ravi") ? { ...one, amount: -200_00 } : one,
    )
    const app = await openedOn(open, { ...start, accounts, items, balanceChecks: checks ?? [] })
    const before = await says(app)
    const entry = given({ toAccountId: idOf("Ravi"), fills: back.id })
    const snapshot = await app.snapshot()
    const shown = withPaid(snapshot, {
      ...{ entry: typed(app, entry), before: null, match: null, paysBill: undefined },
    })
    const saved = await app.saveEntry(entry)
    const now = await says(app)
    expect(said(shown)).toEqual(now)
    expect(now).toEqual(before)
    await app.assumeBills()
    expect(await says(app)).toEqual(now)
    await app.undo(saved)
    expect(await says(app)).toEqual(before)
  })

  it.each([
    ["with less than was planned", 450_00],
    ["just as it was planned", 500_00],
  ])("lets no payment take more, %s, before the job has run", async (_, amount) => {
    // Time settles this one by itself: ₹500 to Savings, which the first payment pays back.
    const first = { ...gift, toAccountId: savings, amount: 500_00 }
    const start = startOf("Main bank", "2027-06-05")
    const items = [
      ...(start.items ?? []).filter(({ id }) => id !== gift.id && id !== all.id),
      ...[first, { ...all, amount: 1_500_00 }],
    ]
    const app = await openedOn(open, { ...start, items })
    await answer(app, given({ toAccountId: savings, amount }))
    await app.assumeBills()
    const { accounts } = await app.snapshot()
    const held = new Map(accounts.map(({ account, balance }) => [account.id, balance]))
    expect([bank, savings, loan].map((id) => held.get(id))).toEqual([
      ...[9_000_00 - 1_000_00 - amount, 9_000_00 + amount, 0],
    ])
  })

  it.each([
    ["planned from the bank", bank],
    ["planned out of the other loan", loan],
  ])("pays no other loan more than is owed on it, before the job has run, %s", async (_, from) => {
    // Yesterday the bank paid ₹800 of ₹1,000, and the job has not stored it. ₹500 are due today.
    const other = idOf("Car loan")
    const start = startOf("Main bank", "2027-06-05")
    const monthly = itemRow("Car payment", {
      ...{ entryKind: "move", label: "loan", rateBps: 0, startsOn: today },
      ...{ accountId: from, toAccountId: other, amount: 500_00 },
    })
    const app = await openedOn(open, {
      ...start,
      accounts: [
        ...(start.accounts ?? []),
        accountRow("Car loan", { position: 5, typeId: typeOf("Loan").id }),
      ],
      balanceChecks: [
        ...(start.balanceChecks ?? []),
        checkRow("Car loan", -1_000_00, { date: "2026-12-20", checkedAt: 1 }),
      ],
      items: [
        ...(start.items?.filter(({ id }) => id !== gift.id) ?? []),
        ...[transfer("Early", "Main bank", "Car loan", 800_00), monthly],
      ],
    })
    const entry = given({ toAccountId: other, amount: 500_00, date: today })
    await app.settle({ itemId: monthly.id, date: today, result: "paid", entry })
    const held = async () => {
      const { accounts } = await app.snapshot()
      return accounts.find(({ account }) => account.id === other)?.balance
    }
    expect(await held()).toBeLessThanOrEqual(0)
    await app.assumeBills()
    expect(await held()).toBe(0)
  })

  it("keeps the loan right beside another transfer that time settles", async () => {
    const toSavings = { ...transfer("To Savings", "Bike loan", "Savings", 500_00) }
    const start = startOf("Main bank", "2027-06-05", [toSavings])
    const items = start.items?.map((one) => {
      if (one.id === all.id) return { ...one, amount: 1_500_00 }
      return one.id === gift.id ? { ...one, toAccountId: bank } : one
    })
    const app = await openedOn(open, { ...start, items: items ?? [] })
    await answer(app, given({ toAccountId: bank }))
    const loanNow = async () =>
      (await app.snapshot()).accounts.find(({ account }) => account.id === loan)?.balance
    expect(await loanNow()).toBe(-200_00)
    await app.assumeBills()
    expect(await loanNow()).toBe(-200_00)
  })

  it("closes one from before the last look at the loan, that somebody opened again", async () => {
    const start = startOf("Main bank", "2027-06-05")
    const early = { ...more("Main bank"), startsOn: "2026-12-22" as const }
    const app = await openedOn(open, {
      ...start,
      items: start.items?.filter(({ id }) => ![all.id, early.id].includes(id)).concat(early) ?? [],
      balanceChecks: [
        ...(start.balanceChecks ?? []).filter(({ accountId }) => accountId !== loan),
        checkRow("Bike loan", 0, { date: day, checkedAt: Date.parse(`${day}T04:30:00Z`) }),
      ],
      settlements: [
        settlementRow("Payment B", "2026-12-22", { result: "reopened" }),
        settlementRow("From the loan", day, { result: "reopened" }),
      ],
    })
    await app.assumeBills()
    await app.saveEntry(
      given({ toAccountId: savings, amount: 100_00, date: today, notFor: [gift.id] }),
    )
    const before = await says(app)
    await answer(app, given({ paysBill: "2026-12-01" }))
    expect(await says(app)).toEqual(before)
  })

  it("closes nothing when money comes into the loan", async () => {
    const start = startOf("Main bank", "2027-06-05")
    const rebate = itemRow("Rebate", {
      ...{ entryKind: "in", label: "income", accountId: loan, amount: 200_00, startsOn: day },
      rule: { repeats: "once" },
    })
    const app = await openedOn(open, {
      ...start,
      items: [...(start.items ?? []).filter(({ id }) => id !== gift.id), rebate],
    })
    await app.settle({ itemId: rebate.id, date: day, result: "paid" })
    await app.assumeBills()
    const { accounts, items } = await app.snapshot()
    expect(accounts.find(({ account }) => account.id === loan)?.balance).toBe(0)
    const waits = items.find(({ item }) => item.name === "Payment B")
    expect(waits?.settlements).toEqual([])
  })

  it("has the interest since its own day in the days ahead", async () => {
    // At 12% a year ₹200 cost ₹2 a month, and the 25th is the day on which that is added.
    const start = startOf("Main bank", "2027-01-25")
    const items = start.items?.map((one) =>
      one.label === "loan" ? { ...one, rateBps: 1_200, startsOn: "2026-12-25" as const } : one,
    )
    const checks = start.balanceChecks?.map((one) =>
      one.accountId === loan ? { ...one, date: "2026-11-25" as const, amount: -990_00 } : one,
    )
    const app = await openedOn(open, { ...start, items: items ?? [], balanceChecks: checks ?? [] })
    await app.assumeBills()
    const before = await says(app)
    const saved = await answer(app, given({ paysBill: "2026-12-01" }))
    expect(await says(app)).toEqual(before)
    await app.undo(saved)
    await answer(app, given({ date: today, paysBill: "2026-12-01" }))
    const now = await says(app)
    expect(now.after).toBeGreaterThanOrEqual(before.after)
  })

  it.each(["00000000-0000-4000-8000-000000000001", "ffffffff-ffff-4fff-8fff-ffffffffffff"])(
    "has a loan give before another one pays it, whatever comes first, with %s",
    async (seriesId) => {
      // The other loan owes ₹1,000 and ₹2,000 more once the bank has them. The first pays it ₹3,000.
      const other = idOf("Car loan")
      const start = startOf("Main bank", "2026-12-26")
      const app = await openedOn(open, {
        ...start,
        accounts: [
          ...(start.accounts ?? []),
          accountRow("Car loan", { position: 5, typeId: typeOf("Loan").id }),
        ],
        balanceChecks: [
          ...(start.balanceChecks ?? []),
          checkRow("Car loan", -1_000_00, { date: "2026-12-20", checkedAt: 1 }),
        ],
        items: [
          ...(start.items ?? [])
            .filter(({ label }) => label === "loan")
            .map((one) => ({ ...one, rateBps: 1_200, amount: 9_000_00 })),
          { ...gift, accountId: other, toAccountId: bank, amount: 2_000_00 },
          { ...transfer("Between", "Bike loan", "Car loan", 3_000_00, today), seriesId },
          itemRow("Car payment", {
            ...{ entryKind: "move", label: "loan", rateBps: 0, startsOn: "2027-06-15" },
            ...{ accountId: savings, toAccountId: other, amount: 500_00 },
          }),
        ],
      })
      await app.assumeBills()
      const snapshot = await app.snapshot()
      const before = said(snapshot)
      const lighter = project(snapshot, 60).map(({ withAwaited }) => withAwaited)
      await answer(app, given({ accountId: other, toAccountId: bank, amount: 2_000_00 }))
      const now = await says(app)
      expect(now.days).toEqual(lighter)
      expect(now.before).toBeGreaterThanOrEqual(before.before)
    },
  )

  it("counts what money for the bank costs, before it is there", async () => {
    // ₹2,000 are owed at 12%, and the payment of today takes all that is.
    const start = startOf("Main bank", today)
    const items = [
      { ...gift, toAccountId: bank, amount: 1_000_00 },
      ...(start.items ?? [])
        .filter(({ label }) => label === "loan")
        .map((one) => ({ ...one, rateBps: 1_200, amount: 5_000_00 })),
    ]
    const checks = start.balanceChecks?.map((one) =>
      one.accountId === loan ? { ...one, amount: -2_000_00 } : one,
    )
    const app = await openedOn(open, { ...start, items, balanceChecks: checks ?? [] })
    await app.assumeBills()
    const snapshot = await app.snapshot()
    const before = said(snapshot)
    const lighter = project(snapshot, 60).map(({ withAwaited }) => withAwaited)
    await answer(app, given({ toAccountId: bank, amount: 1_000_00 }))
    const now = await says(app)
    expect(now.days).toEqual(lighter)
    expect(now.tomorrow).toBeGreaterThanOrEqual(before.tomorrow)
    expect(now.after).toBeGreaterThanOrEqual(before.after)
  })

  it("leaves it open what a friend is to pay, also in a balance check", async () => {
    const waits = transfer("Ravi pays", "Ravi", "Bike loan", 300_00)
    const start = startOf("Main bank", "2027-06-05", [waits])
    const toSavings = { ...gift, toAccountId: savings }
    const items = start.items?.map((one) => (one.id === gift.id ? toSavings : one)) ?? []
    for (const name of ["none", "Ravi pays"]) {
      const settlements = ["From the loan", name]
        .filter((one) => one !== "none")
        .map((one) => settlementRow(one, day, { result: "reopened" }))
      const app = await openedOn(open, { ...start, items, settlements })
      await app.assumeBills()
      const answers = { "From the loan": true, "Everyday card": true }
      const about = { accountId: savings, amount: 9_200_00 }
      await app.checkBalance(checkFor(await app.snapshot(), about, { answers }))
      const { items: after } = await app.snapshot()
      const known = after.find(({ item }) => item.id === waits.id)?.settlements ?? []
      expect(known.some(({ result }) => result === "skipped")).toBe(false)
      expect(after.some(({ item }) => item.id === waits.id)).toBe(true)
    }
  })

  it("leaves it open what a friend is to pay to the loan", async () => {
    const start = startOf("Main bank", "2027-06-05", [
      transfer("Ravi pays", "Ravi", "Bike loan", 300_00),
    ])
    const app = await openedOn(open, start)
    await app.assumeBills()
    await answer(app, given({ paysBill: "2026-12-01" }))
    const { items } = await app.snapshot()
    expect(items.find(({ item }) => item.name === "Ravi pays")?.settlements).toEqual([])
    expect(items.some(({ item }) => item.name === "Payment B")).toBe(true)
  })

  it.each(["reopened", "skipped"] as const)(
    "takes an entry that paid this loan and is what it gives now, whose old date is %s",
    async (bill) => {
      // By a look at it since, more was paid to the loan than was owed, so its old date finds nothing.
      const other = idOf("Car loan")
      const start = startOf("Main bank", "2027-06-05")
      const app = await openedOn(open, {
        ...start,
        accounts: [
          ...(start.accounts ?? []),
          accountRow("Car loan", { position: 5, typeId: typeOf("Loan").id }),
        ],
        balanceChecks: [
          ...(start.balanceChecks ?? []),
          checkRow("Car loan", -1_000_00, { date: "2026-12-20", checkedAt: 1 }),
        ],
        items: [
          ...(start.items ?? []).filter(({ id }) => id !== all.id && id !== gift.id),
          { ...gift, toAccountId: other },
          itemRow("Car payment", {
            ...{ entryKind: "move", label: "loan", rateBps: 0, startsOn: "2027-06-15" },
            ...{ accountId: bank, toAccountId: other, amount: 500_00 },
          }),
        ],
        settlements: [settlementRow("From the loan", day, { result: "reopened" })],
      })
      const entry = given({ accountId: bank, toAccountId: loan })
      const paid = idOf("Payment B")
      await app.settle({ itemId: paid, date: day, result: "paid", entry })
      const answers = { "From the loan": false }
      const about = { accountId: loan, amount: 500_00 }
      await app.checkBalance(checkFor(await app.snapshot(), about, { answers }))
      await answer(app, { ...entry, version: 1, accountId: loan, toAccountId: other, bill })
      const { accounts, items } = await app.snapshot()
      const held = (id: string) => accounts.find(({ account }) => account.id === id)?.balance
      expect([held(loan), held(other)]).toEqual([500_00, -800_00])
      const known = items.find(({ item }) => item.id === paid)?.settlements
      if (bill === "reopened") expect(known).toMatchObject([{ result: "reopened" }])
      else expect(known?.some(({ result }) => result === "paid") ?? false).toBe(false)
    },
  )

  it("is shown as it is stored when an older entry becomes it, before the job has run", async () => {
    // Entered yesterday morning, before somebody looked at the loan and before what was due then.
    const start = startOf("Main bank", "2027-06-05")
    const toSavings = { ...gift, toAccountId: savings }
    const looked = { date: day, checkedAt: Date.parse(`${day}T08:00:00Z`) }
    const app = await openedOn(open, {
      ...start,
      items: start.items?.map((one) => (one.id === gift.id ? toSavings : one)) ?? [],
      balanceChecks: (start.balanceChecks ?? []).map((one) =>
        one.accountId === loan ? { ...one, ...looked } : one,
      ),
      settlements: [settlementRow("From the loan", day, { result: "reopened" })],
    })
    const now = app.clock.now
    app.clock.now = Date.parse(`${day}T06:00:00Z`)
    const old = given({ accountId: bank, toAccountId: savings })
    await app.saveEntry(old)
    const before = typed(app, old)
    app.clock.now = now
    const snapshot = await app.snapshot()
    const input = { ...old, version: 1, accountId: loan }
    const match = {
      ...{ id: gift.id, item: toSavings, due: day, amount: 200_00, replaces: [] },
      ...{ asks: true, isOn: true, isAlike: true },
    }
    const entry = { ...before, accountId: loan }
    const shown = withPaid(snapshot, { entry, before, match, paysBill: undefined })
    await answer(app, input)
    expect(said(shown)).toEqual(await says(app))
  })

  it("is shown in Add as it is stored", async () => {
    const app = await openedOn(open, startOf("Main bank", "2027-06-05"))
    await app.assumeBills()
    const snapshot = await app.snapshot()
    const state = snapshot.items.find(({ item }) => item.id === gift.id)
    if (state === undefined) throw new Error("not planned")
    const input = given({ paysBill: "2026-12-01" })
    const entry = typed(app, input)
    const match = {
      ...{ id: gift.id, item: state.item, due: day, amount: 200_00, replaces: [] },
      ...{ asks: true, isOn: true, isAlike: true },
    }
    const shown = withPaid(snapshot, { entry, before: null, match, paysBill: input.paysBill })
    await answer(app, input)
    expect(said(shown)).toEqual(await says(app))
  })
})

it("stores a busy day before what a loan gave within the statements of one request", async () => {
  const [, open] = moneyWorlds[0]
  const start = startOf("Main bank", "2027-06-05")
  const many = Array.from({ length: 24 }, (_item, index) =>
    transfer(`Part ${String(index)}`, "Main bank", "Bike loan", 10_00),
  )
  const app = await openedOn(open, {
    ...start,
    items: [...(start.items ?? []), ...many],
    settlements: [settlementRow("From the loan", day, { result: "reopened" })],
  })
  const batch = vi.spyOn(env.DB, "batch")
  await answer(app, given({ paysBill: "2026-12-01" }))
  const sent = batch.mock.calls.reduce((sum, [statements]) => sum + statements.length, 0)
  batch.mockRestore()
  expect((await app.snapshot()).assumed.length).toBeGreaterThan(24)
  expect(sent).toBeLessThanOrEqual(25)
})
