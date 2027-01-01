import { env } from "cloudflare:workers"
import { describe, expect, it, vi } from "vitest"
import { withPaid } from "../../src/modules/entry/domain/offers"
import {
  billsAsked,
  billOn,
  type Entry,
  type EntryInput,
  type FromGoal,
} from "../../src/modules/money/domain"
import {
  debtOf,
  type MoneySnapshot,
  payoffWith,
  project,
  safeToSpend,
} from "../../src/modules/timeline/domain"
import { leftOfPlans } from "../../src/modules/timeline/domain/paying-back"
import type { DateKey } from "../../src/shared/date"
import { newId } from "../../src/shared/id"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  entryRow,
  formOf,
  goalRow,
  idOf,
  itemRow,
  personRow,
  settlementRow,
  startCategories,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { checkFor, rowsFor } from "../helpers/check-balance"
import { storedRows } from "../helpers/stored-rows"
import type { MoneyApp } from "../memory/money-app"
import type { Start } from "../memory/world"
import { moneyWorlds, refusal } from "./money-worlds"

/*
 * Christmas Day 2026. On the 24th ₹1,000 paid all of a loan, and ₹300 more found nothing to pay. For
 * the same day ₹200 were planned from the loan to a card, and the app asks about them, as the last
 * bill of the card was just taken as paid. The days ahead have the ₹300 as over, and the next payment
 * of the loan as what pays the ₹200 back. An answer changes nothing about that, whatever day it says.
 */

const [bank, savings, loan, card] = ["Main bank", "Savings", "Bike loan", "Everyday card"].map(
  idOf,
) as [string, string, string, string]
const ravi = idOf("Ravi")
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
/** The same, with all that is stored. */
const left = async (app: MoneyApp) => ({ ...(await says(app)), rows: await storedRows(app) })
const least = (now: ReturnType<typeof said>, before: ReturnType<typeof said>) =>
  Math.min(
    ...[now.tomorrow - before.tomorrow, now.before - before.before, now.after - before.after],
    ...now.days.map((one, at) => one - (before.days[at] ?? 0)),
  )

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

  it.each(["as its answer", "in the list of entries"])(
    "is the same when a part was entered first and is corrected to all of it, %s",
    async (where) => {
      const ends = async (first: number) => {
        const app = await openedOn(open, startOf("Main bank", "2027-06-05"))
        const entry = given({ paysBill: "2026-12-01", amount: first })
        await app.assumeBills()
        await answer(app, entry)
        const all = { ...entry, amount: 200_00, version: 1 }
        if (first !== 200_00)
          await (where === "as its answer" ? answer(app, all) : app.saveEntry(all))
        const soon = await left(app)
        await app.assumeBills()
        return { ...(await left(app)), soon }
      }
      expect(await ends(100_00)).toEqual(await ends(200_00))
    },
  )

  it("leaves a payment from before the day on which the loan gave something", async () => {
    // Payment A clears the loan on the 21st. Payment C finds nothing on the 22nd, and Payment B on the 24th.
    const early = transfer("Payment C", "Main bank", "Bike loan", 300_00, "2026-12-22")
    const start = startOf("Main bank", "2027-06-05", [early])
    const app = await openedOn(open, {
      ...start,
      items:
        start.items?.map((one) =>
          one.id === all.id ? { ...one, startsOn: "2026-12-21" as const } : one,
        ) ?? [],
    })
    await app.assumeBills()
    const before = await says(app)
    await answer(app, given({ paysBill: "2026-12-01" }))
    expect(await says(app)).toEqual(before)
    const { items } = await app.snapshot()
    const results = (name: string) =>
      items.find(({ item }) => item.name === name)?.settlements.map(({ result }) => result)
    expect(results("Payment C")).toEqual([])
    expect(results("Payment B")).toEqual(["skipped"])
  })

  it("closes a payment that waits, once an entry becomes what the loan gave, though it took as much", async () => {
    const start = startOf("Main bank", "2027-06-05")
    const reopened = settlementRow("Payment B", day, { result: "reopened" })
    const app = await openedOn(open, { ...start, settlements: [reopened] })
    await app.assumeBills()
    const old = given({ toAccountId: savings, notFor: [gift.id] })
    await app.saveEntry(old)
    await app.assumeBills()
    await answer(app, { ...given({ paysBill: "2026-12-01" }), id: old.id, version: 1 })
    const { items } = await app.snapshot()
    const waits = items.find(({ item }) => item.name === "Payment B")
    expect(waits?.settlements).toMatchObject([{ result: "skipped" }])
  })

  it("has a payment take what is owed without the old entry, before it is what the loan gave", async () => {
    // Payment A takes the ₹900 that are left, and Payment B nothing until the ₹100 are gone.
    const ends = async (isDeleted: boolean) => {
      const app = await openedOn(open, startOf("Main bank", "2027-06-05"))
      const notFor = [all, gift, more("Main bank")].map(({ id }) => id)
      const paid = { accountId: savings, toAccountId: loan, amount: 100_00 }
      const old = given({ ...paid, date: "2026-12-21", notFor })
      await app.saveEntry(old)
      await app.assumeBills()
      const now = given({ paysBill: "2026-12-01" })
      if (isDeleted) {
        await app.removeEntry({ id: old.id, version: 1 })
        await app.assumeBills()
        await answer(app, now)
      } else await answer(app, { ...now, id: old.id, version: 1 })
      const soon = await left(app)
      await app.assumeBills()
      return { ...(await left(app)), soon }
    }
    expect(await ends(false)).toEqual(await ends(true))
  })

  it("leaves a payment that waits, once what the loan gave has a note", async () => {
    // The loan gave it, and Payment B was opened again since, so it waits and takes the ₹200.
    const start = startOf("Main bank", "2027-06-05")
    const app = await openedOn(open, {
      ...start,
      settlements: [
        settlementRow("Payment B", day, { result: "reopened" }),
        settlementRow("From the loan", day, { result: "paid", transactionId: idOf("Gift") }),
      ],
      transactions: [
        entryRow("Gift", {
          ...{ kind: "move", accountId: loan, toAccountId: card, categoryId: null },
          ...{ amount: 200_00, date: day, itemId: gift.id },
        }),
      ],
    })
    await app.assumeBills()
    const before = await app.snapshot()
    expect(before.accounts.find(({ account }) => account.id === loan)?.balance).toBe(-200_00)
    await app.saveEntry({
      ...given({ note: "For the tickets", paysBill: "2026-12-01" }),
      ...{ id: idOf("Gift"), version: 1 },
    })
    const now = await app.snapshot()
    expect(said(now)).toEqual(said(before))
    expect(now.items.map((one) => one.settlements.map(({ result }) => result))).toEqual(
      before.items.map((one) => one.settlements.map(({ result }) => result)),
    )
  })

  it("closes only the one that is new, once the loan gave more for the same plan", async () => {
    // ₹100 were given, and Payment B, which waits, is to pay them back. Then it was ₹200, of which
    // Payment C would find the rest.
    const start = startOf("Main bank", "2027-06-05", [
      transfer("Payment C", "Main bank", "Bike loan", 100_00),
    ])
    const names = ["Payment B", "Payment C"]
    const sides = { accountId: loan, toAccountId: card, categoryId: null }
    const app = await openedOn(open, {
      ...start,
      items: (start.items ?? []).map((one) =>
        one.name === "Payment B" ? { ...one, amount: 100_00 } : one,
      ),
      settlements: [
        ...names.map((name) => settlementRow(name, day, { result: "reopened" })),
        settlementRow("From the loan", day, { result: "paid", transactionId: idOf("Gift") }),
      ],
      transactions: [
        entryRow("Gift", { ...sides, kind: "move", amount: 100_00, date: day, itemId: gift.id }),
      ],
    })
    await app.assumeBills()
    const before = await says(app)
    const more = { ...given({ paysBill: "2026-12-01" }), id: idOf("Gift"), version: 1 }
    await app.saveEntry(more)
    const { items } = await app.snapshot()
    const closed = items.filter(({ settlements }) =>
      settlements.some(({ result }) => result === "skipped"),
    )
    expect(closed.map(({ item }) => item.name)).toEqual(["Payment C"])
    const now = await says(app)
    expect(least(now, before)).toBeGreaterThanOrEqual(0)
    // The payment that was counted on still is.
    expect(now.tomorrow).toBe(before.tomorrow)
  })

  it("closes two that found the same money, once there is more of it", async () => {
    // ₹100 are owed for both, and then ₹200.
    const start = startOf("Main bank", "2027-06-05", [
      transfer("Payment C", "Main bank", "Bike loan", 100_00),
    ])
    const names = ["Payment B", "Payment C"]
    const app = await openedOn(open, {
      ...start,
      items:
        start.items?.map((one) => (one.name === "Payment B" ? { ...one, amount: 100_00 } : one)) ??
        [],
      settlements: names.map((name) => settlementRow(name, day, { result: "reopened" })),
    })
    await app.assumeBills()
    const before = await says(app)
    const notFor = [gift, more("Main bank")].map(({ id }) => id).concat(idOf("Payment C"))
    const old = given({ toAccountId: savings, amount: 100_00, notFor })
    await app.saveEntry(old)
    await app.assumeBills()
    await answer(app, { ...given({ paysBill: "2026-12-01" }), id: old.id, version: 1 })
    expect(least(await says(app), before)).toBeGreaterThanOrEqual(0)
  })

  it.each([true, false])(
    "is as if it was entered anew when it paid the loan before, once the job has run: %s",
    async (hasRun) => {
      // ₹300 were entered as Payment B, so Payment A takes ₹700, and Payment C takes the ₹300 after all.
      const ends = async (isDeleted: boolean) => {
        const start = startOf("Main bank", "2027-06-05", [
          transfer("Payment C", "Main bank", "Bike loan", 300_00),
        ])
        const app = await openedOn(open, start)
        const paid = { accountId: bank, toAccountId: loan, amount: 300_00 }
        const old = given({ ...paid, date: "2026-12-23" })
        await app.settle({ itemId: idOf("Payment B"), date: day, result: "paid", entry: old })
        if (hasRun) await app.assumeBills()
        const now = given({ paysBill: "2026-12-01" })
        if (isDeleted) {
          await app.assumeBills()
          await app.removeEntry({ id: old.id, version: 1, bill: "reopened" })
          await app.assumeBills()
          await answer(app, now)
        } else {
          const snapshot = await app.snapshot()
          const item = snapshot.items.find((one) => one.item.id === gift.id)?.item
          const before = [...snapshot.accounts]
            .flatMap(({ entries }) => entries)
            .find(({ id }) => id === old.id)
          if (item === undefined || before === undefined) throw new Error("not there")
          const entry = { ...typed(app, now), id: old.id }
          const match = { id: gift.id, item, due: day, amount: gift.amount, asks: true, isOn: true }
          const shown = withPaid(snapshot, {
            ...{ entry, before, paysBill: "2026-12-01" },
            match: { ...match, isAlike: true, replaces: [] },
          })
          await answer(app, { ...now, id: old.id, version: 1, bill: "reopened" })
          expect(await says(app)).toEqual(said(shown))
        }
        const soon = await left(app)
        await app.assumeBills()
        return { ...(await left(app)), soon }
      }
      expect(await ends(false)).toEqual(await ends(true))
    },
  )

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
    // A74: nothing is left of the plan, and the loan still has its page and its place in Plan.
    const paid = await app.snapshot()
    expect(debtOf(paid).loans).toMatchObject([{ id: loan, owed: 200_00 }])
    expect(payoffWith(paid, 0)).toMatchObject({ ends: "on", date: "2027-06-05" })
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

  const partly = (["2026-12-23", day] as const).flatMap((due) =>
    (["2026-12-21", "2026-12-22", "2026-12-23", day] as const).flatMap((date) =>
      [true, false].map((hasRun) => ({ due, date, hasRun })),
    ),
  )
  it.each(partly)(
    "A82: lets no payment of $due that found a part take more: made on $date, job $hasRun",
    async ({ due, date, hasRun }) => {
      // ₹300 are planned to pay ₹100. On the 24th the loan gives ₹100 to Savings, before it is paid.
      const start = startOf("Main bank", "2027-06-05")
      const item = { ...gift, toAccountId: savings, amount: 100_00 }
      const app = await openedOn(open, {
        ...start,
        items: [
          ...(start.items ?? []).filter(({ label }) => label === "loan"),
          ...[item, { ...all, amount: 300_00, startsOn: due }],
        ],
        balanceChecks: (start.balanceChecks ?? []).map((one) =>
          one.accountId === loan ? { ...one, amount: -100_00 } : one,
        ),
      })
      if (hasRun) await app.assumeBills()
      const snapshot = await app.snapshot()
      const entry = given({ toAccountId: savings, amount: 100_00, date })
      const shown = withPaid(snapshot, {
        ...{ entry: typed(app, entry), before: null, paysBill: undefined },
        match: {
          ...{ id: item.id, item, due: day, amount: item.amount },
          ...{ asks: true, isOn: true, isAlike: true },
          replaces: snapshot.assumed.filter(({ itemId }) => itemId === item.id),
        },
      })
      await answer(app, entry)
      const now = await app.snapshot()
      expect(said(shown)).toEqual(said(now))
      expect(shown.items.map(({ settlements }) => settlements.length)).toEqual(
        now.items.map(({ settlements }) => settlements.length),
      )
      await app.assumeBills()
      const { accounts } = await app.snapshot()
      const held = new Map(accounts.map(({ account, balance }) => [account.id, balance]))
      const paid = due === day ? 200_00 : 100_00
      expect([bank, savings, loan].map((id) => held.get(id))).toEqual([
        ...[9_000_00 - paid, 9_100_00, paid - 200_00],
      ])
    },
  )

  it.each([
    ["the app took it as given", true],
    ["somebody recorded it", false],
  ])(
    "A84: closes no payment that waits for the interest of an earlier day, once %s",
    async (_, isTaken) => {
      // Interest is added on the 23rd. Payment B was opened again, and takes the ₹200 of the 24th.
      const start = startOf("Main bank", "2026-12-23")
      const app = await openedOn(open, {
        ...start,
        items: [
          ...(start.items ?? []).filter(
            ({ id }) => ![all.id, gift.id, idOf("Payment B")].includes(id),
          ),
          ...[
            { ...gift, toAccountId: savings },
            { ...more("Main bank"), amount: 200_00 },
          ],
        ].map((one) => (one.label === "loan" ? { ...one, rateBps: 1_200 } : one)),
        balanceChecks: (start.balanceChecks ?? []).map((one) =>
          one.accountId === loan ? { ...one, amount: 0 } : one,
        ),
        settlements: [settlementRow("Payment B", day, { result: "reopened" })],
      })
      await app.assumeBills()
      const made = (await app.snapshot()).assumed.find(({ itemId }) => itemId === gift.id)
      const entry = given({ toAccountId: savings })
      if (!isTaken) await answer(app, entry)
      const before = await says(app)
      const known = isTaken ? made?.id : entry.id
      const row = (await app.rows("transactions")).find(({ id }) => id === known)
      if (row === undefined) throw new Error("not made")
      const earlier = given({ toAccountId: savings, date: "2026-12-22" })
      if (isTaken) await answer(app, earlier)
      else await app.saveEntry({ ...earlier, id: row.id, version: row.version })
      const now = await app.snapshot()
      expect(now.accounts.find(({ account }) => account.id === loan)?.balance).toBeLessThan(-200_00)
      expect(said(now).tomorrow).toBe(before.tomorrow)
    },
  )

  it("is as if it was entered anew when a payment of the loan becomes what the app took as given", async () => {
    // The payment of the 23rd cleared the loan, so that of the 24th took nothing. Savings was to pay
    // Ravi on the 24th, which the app took as made. It was the loan that paid him.
    const old = given({ accountId: bank, toAccountId: loan, amount: 100_00, date: "2026-12-23" })
    const now = given({ toAccountId: ravi, amount: 100_00 })
    const regular = transfer("Regular", "Savings", "Ravi", 100_00)
    const ends = async (isDeleted: boolean) => {
      const start = startOf("Main bank", day)
      const back = { ...transfer("Back to Ravi", "Bike loan", "Ravi", 100_00), since: 1 }
      const app = await openedOn(open, {
        ...start,
        items: [
          ...(start.items ?? []).filter(({ label }) => label === "loan"),
          ...[back, regular, { ...more("Main bank"), amount: 100_00, startsOn: today }],
        ],
        balanceChecks: (start.balanceChecks ?? []).map((one) =>
          [loan, ravi].includes(one.accountId) ? { ...one, amount: -100_00 } : one,
        ),
      })
      const pays = { itemId: idOf("Payment B"), date: today, result: "paid" } as const
      await app.settle({ ...pays, entry: old })
      await app.assumeBills()
      const settles = { itemId: regular.id, date: day, result: "paid" } as const
      if (isDeleted) {
        await app.removeEntry({ id: old.id, version: 1, bill: "reopened" })
        await app.assumeBills()
        await app.settle({ ...settles, entry: { ...now, id: newId() } })
      } else {
        await app.settle({
          ...settles,
          entry: { ...now, id: old.id, version: 1, bill: "reopened" },
        })
      }
      const soon = await left(app)
      await app.assumeBills()
      const { accounts } = await app.snapshot()
      return { ...(await left(app)), soon, held: accounts.map(({ balance }) => balance) }
    }
    expect(await ends(false)).toEqual(await ends(true))
  })

  it.each([
    // The payment that cleared the loan was none, so that of the 24th was to take the ₹100.
    { due: today, wasOn: "2026-12-23", isOn: today },
    // Payment B is open again, and it takes what the loan had given.
    { due: day, wasOn: today, isOn: day },
  ] as const)(
    "A85: a payment for $due made on $wasOn becomes what the app took as given, on $isOn",
    async ({ due, wasOn, isOn }) => {
      const old = given({ accountId: bank, toAccountId: loan, amount: 100_00, date: wasOn })
      const now = given({ toAccountId: savings, amount: 100_00, date: isOn })
      const ends = async (isDeleted: boolean) => {
        const start = startOf("Main bank", day)
        const app = await openedOn(open, {
          ...start,
          items: [
            ...(start.items ?? []).filter(({ label }) => label === "loan"),
            { ...gift, toAccountId: savings, amount: 100_00 },
            { ...all, amount: 100_00, startsOn: due === today ? day : today },
            { ...more("Main bank"), amount: 100_00, startsOn: due },
          ],
          balanceChecks: (start.balanceChecks ?? []).map((one) =>
            one.accountId === loan ? { ...one, amount: -100_00 } : one,
          ),
        })
        if (due === day) await app.assumeBills()
        const pays = { itemId: idOf("Payment B"), date: due, result: "paid" } as const
        await app.settle({ ...pays, entry: old })
        await app.assumeBills()
        const made = (await app.rows("transactions")).find(({ id }) => id === old.id)
        if (made === undefined) throw new Error("not made")
        if (isDeleted) {
          await app.removeEntry({ id: old.id, version: made.version, bill: "reopened" })
          await app.assumeBills()
          await answer(app, { ...now, id: newId() })
        } else {
          await answer(app, { ...now, id: old.id, version: made.version, bill: "reopened" })
        }
        const soon = await left(app)
        await app.assumeBills()
        const { accounts, items } = await app.snapshot()
        return {
          ...{ ...(await left(app)), soon, held: accounts.map(({ balance }) => balance) },
          dates: items.map((one) => one.settlements.map(({ date, result }) => [date, result])),
        }
      }
      expect(await ends(false)).toEqual(await ends(true))
    },
  )

  // What the loan gave on the 23rd, `payer` paid back on the 24th. Somebody says that it was another day,
  // and `other` would then find some of that, if the job worked with the answer alone.
  it.each([
    { payer: "Savings", other: "2026-12-22", isOn: "2026-12-21" },
    { payer: "Everyday card", other: "2026-12-22", isOn: "2026-12-21" },
    { payer: "Savings", other: today, isOn: today },
    { payer: "Savings", other: "2027-01-05", isOn: today },
  ] as const)(
    "A87: has $payer pay a loan as with the job run first, not the payment of $other",
    async ({ payer, other, isOn }) => {
      const ends = async (hasRun: boolean) => {
        const start = startOf("Main bank", "2027-06-05")
        const app = await openedOn(open, {
          ...start,
          items: [
            ...(start.items ?? []).filter(({ label }) => label === "loan"),
            { ...gift, toAccountId: savings, startsOn: "2026-12-23" },
            { ...transfer("Other", "Main bank", "Bike loan", 500_00), startsOn: other },
            { ...transfer("Back", payer, "Bike loan", 200_00), startsOn: day },
          ],
          balanceChecks: (start.balanceChecks ?? []).map((one) =>
            one.accountId === loan ? { ...one, amount: 0 } : one,
          ),
        })
        if (hasRun) await app.assumeBills()
        const pays = { itemId: gift.id, date: "2026-12-23", result: "paid" } as const
        const entry = given({ toAccountId: savings, date: isOn })
        await app.settle({ ...pays, entry })
        const soon = await left(app)
        await app.assumeBills()
        const { accounts } = await app.snapshot()
        const held = accounts.map(({ account, balance }) => [account.name, balance])
        return { ...(await left(app)), soon, held }
      }
      const [soon, late] = [await ends(false), await ends(true)]
      expect(soon).toEqual(late)
      expect(soon.held).toContainEqual(["Main bank", 9_000_00])
    },
  )

  it("leaves the days ahead as they were when the loan gave less, before the job has run", async () => {
    // Savings pay back what the loan gave, ₹1,100 in place of ₹1,200. It gives ₹100 more on the 28th,
    // which the bank pays back on the 5th, as was counted on before.
    const start = startOf("Main bank", "2027-01-05")
    const app = await openedOn(open, {
      ...start,
      items: [
        ...(start.items ?? []).filter(({ label }) => label === "loan"),
        { ...gift, toAccountId: savings, amount: 1_200_00 },
        transfer("Back", "Savings", "Bike loan", 2_200_00),
        transfer("Later", "Bike loan", "Savings", 100_00, "2026-12-28"),
      ],
    })
    const before = await says(app)
    await answer(app, given({ toAccountId: savings, amount: 1_100_00 }))
    expect(await says(app)).toEqual(before)
    await app.assumeBills()
    expect(await says(app)).toEqual(before)
    const { accounts } = await app.snapshot()
    expect(accounts.find(({ account }) => account.id === loan)?.balance).toBe(0)
  })

  it.each(
    (["skipped", "reopened"] as const).flatMap((bill) =>
      // What was settled in October is not among the facts any more.
      ([day, "2026-10-05"] as const).flatMap((due) =>
        (["goes on", "has ended", "was ended by hand", "was planned once"] as const).map(
          (plan) => ({
            bill,
            due,
            plan,
          }),
        ),
      ),
    ),
  )(
    "A89: is as if it was entered anew when what the entry had paid on $due, of what $plan, is $bill",
    async ({ bill, due, plan }) => {
      // ₹900 were entered as the loan's own payment. They went the other way, as was planned for the
      // 26th. What waits since then takes its ₹500 when that payment is skipped.
      const last = "zz-last"
      const ends = async (isDeleted: boolean) => {
        const start = startOf("Main bank", due)
        const own = (start.items ?? []).filter(({ label }) => label === "loan")
        const paid = { accountId: bank, toAccountId: loan, amount: 900_00, date: today }
        const old = entryRow("Paid", { ...paid, kind: "move", itemId: idOf("Loan payment") })
        const app = await openedOn(open, {
          ...start,
          items: [
            ...own.map((one) => ({
              ...{ ...one, amount: 1_000_00 },
              ...(plan.includes("ended") && { status: "ended" as const, endsOn: day }),
              ...(plan === "was ended by hand" && { label: "move" as const, rateBps: null }),
              ...(plan === "was planned once" && {
                label: "move" as const,
                rateBps: null,
                rule: { repeats: "once" as const },
              }),
            })),
            // Of one day the first one by its id takes what is owed, so this one comes last.
            { ...transfer("Last", "Main bank", "Bike loan", 500_00), id: last, seriesId: last },
            { ...transfer("Lent", "Bike loan", "Main bank", 900_00, "2026-12-26"), id: gift.id },
          ],
          transactions: [old],
          settlements: [
            { ...settlementRow("Last", day, { result: "reopened" }), itemId: last },
            { ...settlementRow("Loan payment", due), transactionId: old.id, pastSettled: true },
            ...(due === day || plan === "was planned once"
              ? []
              : plan === "has ended"
                ? // On the day after that nobody said anything, so it is open as well once it goes on.
                  (["2026-11-05"] as const)
                : (["2026-11-05", "2026-12-05"] as const)
            ).map((date) =>
              settlementRow("Loan payment", date, { result: "skipped", pastSettled: true }),
            ),
          ],
        })
        await app.assumeBills()
        const now = given({ toAccountId: bank, amount: 900_00, date: today })
        const pays = { itemId: gift.id, date: "2026-12-26", result: "paid" } as const
        if (isDeleted) {
          await app.removeEntry({ id: old.id, version: 1, bill })
          await app.assumeBills()
          await app.settle({ ...pays, entry: now })
        } else await app.settle({ ...pays, entry: { ...now, id: old.id, version: 1, bill } })
        const soon = await left(app)
        await app.assumeBills()
        const known = await app.rows("settlements")
        const dates = [idOf("Loan payment"), last].map((id) =>
          known
            .filter(({ itemId }) => itemId === id)
            .map(({ date, result }) => `${date} ${result}`)
            .toSorted(),
        )
        return { ...(await left(app)), soon, dates }
      }
      const changed = await ends(false)
      expect(changed).toEqual(await ends(true))
      if (bill === "skipped") expect(changed.dates).toContainEqual([`${day} reopened`])
    },
  )

  it.each(
    (["skipped", "reopened"] as const).flatMap((bill) =>
      // What was settled in October is not among the facts any more.
      (["2026-10-05", "2026-12-05"] as const).flatMap((due) =>
        [due, today].map((on) => ({ bill, due, on })),
      ),
    ),
  )(
    "A90: is as if it was entered anew when it was what the loan gave for $due, made on $on, which is $bill",
    async ({ bill, due, on }) => {
      // The loan gives ₹900 each month and gets ₹1,000. What was taken as given on one of those days
      // was what it was to give on the 26th. ₹500 more wait since yesterday.
      const last = "zz-last"
      const ends = async (isDeleted: boolean) => {
        const start = startOf("Main bank", "2026-10-25")
        const own = (start.items ?? []).filter(({ label }) => label === "loan")
        const monthly = itemRow("Monthly", {
          ...{ entryKind: "move", label: "move", accountId: loan, toAccountId: savings },
          ...{ amount: 900_00, startsOn: "2026-10-05" },
        })
        const app = await openedOn(open, {
          ...start,
          balanceChecks: (start.balanceChecks ?? []).map((one) => {
            const amount =
              one.accountId === loan ? -1_200_00 : one.accountId === bank ? 20_000_00 : one.amount
            return { ...one, amount, date: "2026-09-25" }
          }),
          items: [
            ...own.map((one) => ({ ...one, amount: 1_000_00 })),
            monthly,
            { ...transfer("Last", "Main bank", "Bike loan", 500_00), id: last, seriesId: last },
            { ...transfer("Lent", "Bike loan", "Main bank", 900_00, "2026-12-26"), id: gift.id },
          ],
          settlements: [{ ...settlementRow("Last", day, { result: "reopened" }), itemId: last }],
        })
        Object.assign(app.clock, { today: on, now: Date.parse(`${on}T06:30:00Z`) })
        const old = given({ toAccountId: savings, amount: 900_00, date: on })
        await app.settle({ itemId: monthly.id, date: due, result: "paid", entry: old })
        for (const date of ["2026-11-06", "2026-12-06", today] as const) {
          Object.assign(app.clock, { today: date, now: Date.parse(`${date}T06:30:00Z`) })
          await app.assumeBills()
        }
        const now = given({ toAccountId: bank, amount: 900_00, date: today })
        const pays = { itemId: gift.id, date: "2026-12-26", result: "paid" } as const
        if (isDeleted) {
          await app.removeEntry({ id: old.id, version: 1, bill })
          await app.assumeBills()
          await app.settle({ ...pays, entry: now })
        } else await app.settle({ ...pays, entry: { ...now, id: old.id, version: 1, bill } })
        const soon = await left(app)
        await app.assumeBills()
        const { items } = await app.snapshot()
        const dates = items.map((one) =>
          one.settlements.map(({ date, result }) => `${date} ${result}`).toSorted(),
        )
        return { ...(await left(app)), soon, dates }
      }
      const changed = await ends(false)
      expect(changed).toEqual(await ends(true))
      if (bill === "reopened") expect(changed.dates).toContainEqual([`${day} reopened`])
    },
  )

  it.each(
    // What was settled in October is not among the facts any more.
    (["2026-10-05", "2026-12-05"] as const).flatMap((due) =>
      [due, today].map((on) => ({ due, on })),
    ),
  )(
    "A90b: is as if it was entered anew when the bank had given it for $due, made on $on",
    async ({ due, on }) => {
      // The loan gives ₹900 each month and gets ₹1,000. One of those was entered as given by the bank,
      // and that is put right. ₹500 more wait since yesterday.
      const last = "zz-last"
      const ends = async (isDeleted: boolean) => {
        const start = startOf("Main bank", "2026-10-25")
        const own = (start.items ?? []).filter(({ label }) => label === "loan")
        const monthly = itemRow("Monthly", {
          ...{ entryKind: "move", label: "move", accountId: loan, toAccountId: savings },
          ...{ amount: 900_00, startsOn: "2026-10-05" },
        })
        const app = await openedOn(open, {
          ...start,
          balanceChecks: (start.balanceChecks ?? []).map((one) => {
            const amount =
              one.accountId === loan ? -1_200_00 : one.accountId === bank ? 20_000_00 : one.amount
            return { ...one, amount, date: "2026-09-25" }
          }),
          items: [
            ...own.map((one) => ({ ...one, amount: 1_000_00 })),
            monthly,
            { ...transfer("Last", "Main bank", "Bike loan", 500_00), id: last, seriesId: last },
            { ...transfer("Lent", "Bike loan", "Main bank", 900_00, "2026-12-26"), id: gift.id },
          ],
          settlements: [{ ...settlementRow("Last", day, { result: "reopened" }), itemId: last }],
        })
        Object.assign(app.clock, { today: on, now: Date.parse(`${on}T06:30:00Z`) })
        const old = given({ accountId: bank, toAccountId: savings, amount: 900_00, date: on })
        await app.settle({ itemId: monthly.id, date: due, result: "paid", entry: old })
        for (const date of ["2026-11-06", "2026-12-06", today] as const) {
          Object.assign(app.clock, { today: date, now: Date.parse(`${date}T06:30:00Z`) })
          await app.assumeBills()
        }
        const now = given({ toAccountId: savings, amount: 900_00, date: on })
        const pays = { itemId: monthly.id, date: due, result: "paid" } as const
        if (isDeleted) {
          await app.removeEntry({ id: old.id, version: 1, bill: "reopened" })
          await app.assumeBills()
          await app.settle({ ...pays, entry: now })
        } else await app.saveEntry({ ...now, id: old.id, version: 1 })
        const soon = await left(app)
        await app.assumeBills()
        const { items } = await app.snapshot()
        const dates = items
          .find(({ item }) => item.id === last)
          ?.settlements.map(({ result }) => result)
        return { ...(await left(app)), soon, dates }
      }
      const changed = await ends(false)
      expect(changed).toEqual(await ends(true))
    },
  )

  it.each(
    (["skipped", "reopened"] as const).flatMap((bill) =>
      (["goes on", "was planned once"] as const).map((plan) => ({ bill, plan })),
    ),
  )(
    "N10: closes what an entry had paid in October, of what $plan, once that is $bill and the loan is cleared",
    async ({ bill, plan }) => {
      const ends = async (isDeleted: boolean) => {
        const start = startOf("Main bank", "2026-10-05")
        const own = (start.items ?? []).filter(({ label }) => label === "loan")
        const app = await openedOn(open, {
          ...start,
          items: [
            ...own.map((one) => ({
              ...one,
              ...(plan === "was planned once" && {
                ...{ label: "move" as const, rateBps: null, rule: { repeats: "once" as const } },
              }),
            })),
            all,
            transfer("From the loan", "Bike loan", "Main bank", 200_00),
          ],
          settlements: (plan === "goes on" ? (["2026-11-05", "2026-12-05"] as const) : []).map(
            (date) => settlementRow("Loan payment", date, { result: "skipped", pastSettled: true }),
          ),
        })
        const old = given({
          accountId: bank,
          toAccountId: loan,
          amount: 500_00,
          date: "2026-10-05",
        })
        const due = { itemId: idOf("Loan payment"), date: "2026-10-05", result: "paid" } as const
        await app.settle({ ...due, entry: old })
        await app.assumeBills()
        const now = given({ toAccountId: bank })
        const pays = { itemId: gift.id, date: day, result: "paid" } as const
        if (isDeleted) {
          await app.removeEntry({ id: old.id, version: 1, bill })
          await app.assumeBills()
          await app.settle({ ...pays, entry: now })
        } else await app.settle({ ...pays, entry: { ...now, id: old.id, version: 1, bill } })
        const soon = await left(app)
        await app.assumeBills()
        const rows = await app.rows("settlements")
        return {
          ...(await left(app)),
          soon,
          left: rows.find(({ itemId, date }) => itemId === due.itemId && date === due.date)?.result,
        }
      }
      expect(await ends(false)).toEqual(await ends(true))
    },
  )

  it("A90: takes the place of what was assumed in October as if that was changed", async () => {
    // What the loan was to give each month was taken as given. The next payment paid it back, and the
    // ₹300 that wait since then found nothing.
    const ends = async (isChanged: boolean) => {
      const start = startOf("Main bank", "2027-06-05")
      const due = "2026-10-05"
      const monthly = itemRow("Monthly", {
        ...{ entryKind: "move", label: "move", accountId: loan, toAccountId: savings },
        ...{ amount: 200_00, startsOn: due },
      })
      const assumed = entryRow("Assumed", {
        ...{ kind: "move", accountId: loan, toAccountId: savings, amount: 200_00, date: due },
        ...{ itemId: monthly.id, assumed: true },
      })
      const app = await openedOn(open, {
        ...start,
        items: [...(start.items ?? []).filter(({ id }) => id !== gift.id), monthly],
        transactions: [assumed],
        settlements: [
          settlementRow("Monthly", due, { transactionId: assumed.id, pastSettled: true }),
          ...(["2026-11-05", "2026-12-05"] as const).map((date) =>
            settlementRow("Monthly", date, { result: "skipped", pastSettled: true }),
          ),
        ],
      })
      await app.assumeBills()
      const now = given({ toAccountId: savings, date: today })
      if (isChanged) await app.saveEntry({ ...now, id: assumed.id, version: 1 })
      else await app.settle({ itemId: monthly.id, date: due, result: "paid", entry: now })
      const first = await says(app)
      const soon = await left(app)
      await app.assumeBills()
      expect(await says(app)).toEqual(first)
      return { ...(await left(app)), soon }
    }
    expect(await ends(false)).toEqual(await ends(true))
  })

  it("closes nothing for a new note on what paid a friend back, beside a later plan with them", async () => {
    // The loan gave Ravi ₹200 for the first plan. Then ₹200 more were borrowed and planned from the
    // bank, for an earlier day. That entry goes on paying the first plan, whatever is noted on it.
    const at = (date: DateKey) => Date.parse(`${date}T06:30:00Z`)
    const start = startOf("Main bank", "2027-06-05")
    const names = ["Payment B", "Payment C"]
    const paid = { ...given({ toAccountId: idOf("Ravi"), date: "2026-12-23" }), id: idOf("Paid") }
    const app = await openedOn(open, {
      ...start,
      items: [
        ...(start.items ?? []).filter(({ label }) => label === "loan"),
        ...names.map((name) => transfer(name, "Main bank", "Bike loan", 200_00)),
        { ...transfer("First", "Bike loan", "Ravi", 200_00, today), since: at("2026-12-22") },
        { ...transfer("Then", "Main bank", "Ravi", 200_00), since: at(day) },
      ],
      settlements: names.map((name) => settlementRow(name, day, { result: "reopened" })),
      balanceChecks: (start.balanceChecks ?? []).map((one) =>
        one.accountId === loan
          ? { ...one, amount: 0 }
          : one.accountId === idOf("Ravi")
            ? { ...one, amount: -200_00 }
            : one,
      ),
      transactions: [
        entryRow("Paid", {
          ...{ kind: "move", accountId: loan, toAccountId: idOf("Ravi"), categoryId: null },
          ...{ amount: 200_00, date: "2026-12-23", personSince: at("2026-12-23") },
        }),
        entryRow("Lent", {
          ...{ kind: "move", accountId: idOf("Ravi"), toAccountId: bank, categoryId: null },
          ...{ amount: 200_00, date: day, personSince: at(day) - 1 },
        }),
      ],
    })
    await app.assumeBills()
    const dates = async () =>
      (await app.snapshot()).items.map(({ item, settlements }) => [
        item.name,
        settlements.map(({ result }) => result),
      ])
    const [before, asked] = [await says(app), await dates()]
    expect(asked).toContainEqual(["Payment C", ["reopened"]])
    await app.saveEntry({ ...paid, version: 1, note: "For the tickets" })
    expect(await dates()).toEqual(asked)
    expect(await says(app)).toEqual(before)
  })

  it("keeps a payment that waits and has enough to pay without what the loan gave", async () => {
    // The loan still owes ₹1,000, so Payment B is counted on with or without the ₹200.
    const start = startOf("Main bank", "2027-06-05")
    const names = ["From the loan", "Payment B"]
    const app = await openedOn(open, {
      ...start,
      items: (start.items ?? [])
        .filter(({ id }) => id !== all.id)
        .map((one) => (one.id === gift.id ? { ...one, toAccountId: savings } : one)),
      settlements: names.map((name) => settlementRow(name, day, { result: "reopened" })),
    })
    await app.assumeBills()
    const before = await says(app)
    await answer(app, given({ toAccountId: savings }))
    expect(await says(app)).toEqual(before)
  })

  it("is the same before the job has run when an entry becomes less than the app takes as given", async () => {
    // The loan gave ₹200, which Payment B paid back. Then an entry of today turns out to be ₹100 of it.
    const ends = async (hasRun: boolean) => {
      const start = startOf("Main bank", "2027-06-05")
      const app = await openedOn(open, {
        ...start,
        items: (start.items ?? []).map((one) =>
          one.id === gift.id ? { ...one, toAccountId: savings, startsOn: "2026-12-23" } : one,
        ),
      })
      if (hasRun) await app.assumeBills()
      const notFor = (start.items ?? []).map(({ id }) => id)
      const old = given({ accountId: bank, toAccountId: savings, amount: 100_00, notFor })
      await app.saveEntry({ ...old, date: today })
      const pays = { itemId: gift.id, date: "2026-12-23", result: "paid" } as const
      const now = given({ toAccountId: savings, amount: 100_00, date: "2026-12-23" })
      await app.settle({ ...pays, entry: { ...now, id: old.id, version: 1 } })
      const soon = await left(app)
      await app.assumeBills()
      const { accounts } = await app.snapshot()
      return { ...(await left(app)), soon, held: accounts.map(({ balance }) => balance) }
    }
    expect(await ends(false)).toEqual(await ends(true))
  })

  it.each(["as its answer", "in the list of entries"])(
    "closes nothing for a new note where two wait for the same money, %s",
    async (where) => {
      // Payment B takes the ₹200, so nothing is left for Payment C. Both were opened again.
      const names = ["Payment B", "Payment C"]
      const start = startOf("Main bank", "2027-06-05", [
        transfer("Payment C", "Main bank", "Bike loan", 200_00),
      ])
      const app = await openedOn(open, {
        ...start,
        items: (start.items ?? []).map((one) =>
          one.id === gift.id ? { ...one, toAccountId: savings } : one,
        ),
        settlements: names.map((name) => settlementRow(name, day, { result: "reopened" })),
      })
      await app.assumeBills()
      const entry = given({ toAccountId: savings })
      if (where === "in the list of entries") await answer(app, entry)
      const dates = async () =>
        (await app.snapshot()).items
          .filter(({ item }) => names.includes(item.name))
          .map(({ settlements }) => settlements.map(({ result }) => result))
      const [before, asked] = [await says(app), await dates()]
      expect(asked).toEqual([["reopened"], ["reopened"]])
      const note = { ...entry, note: "For the tickets" }
      if (where === "as its answer") await answer(app, note)
      else await app.saveEntry({ ...note, version: 1 })
      expect(await says(app)).toEqual(before)
      expect(await dates()).toEqual(asked)
    },
  )

  it.each([true, false])(
    "keeps a payment that is counted on once the one in its place is gone, deleted first: %s",
    async (isDeleted) => {
      // The loan gave ₹200, and ₹200 paid it back. Without those, Payment B is to do that.
      const start = startOf("Main bank", "2027-06-05")
      const app = await openedOn(open, {
        ...start,
        items: (start.items ?? []).map((one) =>
          one.id === gift.id
            ? { ...one, toAccountId: savings }
            : one.name === "Payment B"
              ? { ...one, amount: 200_00 }
              : one,
        ),
        settlements: [settlementRow("Payment B", day, { result: "reopened" })],
      })
      await app.assumeBills()
      const counted = await says(app)
      const notFor = (start.items ?? []).map(({ id }) => id)
      const paid = given({ accountId: bank, toAccountId: loan, notFor })
      await app.saveEntry(paid)
      const now = given({ toAccountId: savings })
      if (isDeleted) {
        await app.removeEntry({ id: paid.id, version: 1 })
        await answer(app, now)
      } else await answer(app, { ...now, id: paid.id, version: 1 })
      expect(await says(app)).toEqual(counted)
    },
  )

  it.each(
    [true, false].flatMap((isTaken) =>
      [100_00, 0].flatMap((other) =>
        (["2026-12-22", "2026-12-23"] as const).map((date) => ({ isTaken, other, date })),
      ),
    ),
  )(
    "A86: keeps the payment that was counted on: taken $isTaken, $other more planned, now on $date",
    async ({ isTaken, other, date }) => {
      // The loan's own payment of ₹300 was opened again. It takes the ₹200 of the 24th, and what is
      // planned for today. An earlier day only adds some paise of interest.
      const start = startOf("Main bank", day)
      const own = (start.items ?? []).filter(({ label }) => label === "loan")
      const app = await openedOn(open, {
        ...start,
        items: [
          ...own.map((one) => ({ ...one, rateBps: 1_200, amount: 300_00 })),
          { ...gift, toAccountId: savings },
          ...(other > 0 ? [transfer("Also", "Bike loan", "Savings", other, today)] : []),
        ],
        settlements: [settlementRow("Loan payment", day, { result: "reopened" })],
      })
      const cleared = given({ accountId: bank, toAccountId: loan, amount: 1_000_00 })
      const notFor = own.map(({ id }) => id)
      await app.saveEntry({ ...cleared, date: "2026-12-21", notFor })
      await app.assumeBills()
      const made = (await app.snapshot()).assumed.find(({ itemId }) => itemId === gift.id)
      const entry = given({ toAccountId: savings })
      if (!isTaken) await answer(app, entry)
      const before = await says(app)
      const known = isTaken ? made?.id : entry.id
      const row = (await app.rows("transactions")).find(({ id }) => id === known)
      if (row === undefined) throw new Error("not made")
      const earlier = given({ toAccountId: savings, date })
      if (isTaken) await answer(app, earlier)
      else await app.saveEntry({ ...earlier, id: row.id, version: row.version })
      const now = await says(app)
      expect(now.tomorrow).toBeLessThanOrEqual(before.tomorrow)
      expect(now.tomorrow).toBeGreaterThan(before.tomorrow - 1_00)
      const { items } = await app.snapshot()
      expect(items.flatMap((one) => one.settlements.map(({ result }) => result))).toContain(
        "reopened",
      )
    },
  )

  it("pays no other loan more than is owed on it, before the job has run", async () => {
    // Yesterday the bank paid ₹800 of ₹1,000, and the job has not stored it. ₹500 are due today.
    const other = idOf("Car loan")
    const start = startOf("Main bank", "2027-06-05")
    const monthly = itemRow("Car payment", {
      ...{ entryKind: "move", label: "loan", rateBps: 0, startsOn: today },
      ...{ accountId: bank, toAccountId: other, amount: 500_00 },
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

  it.each([
    ["income", "in", "Salary"],
    ["a refund", "back", "House"],
  ] as const)("N56: is the same when %s of the loan becomes what it gives", async (_, kind, of) => {
    const app = await openedOn(open, startOf("Main bank", "2027-06-05"))
    await app.assumeBills()
    const rebate = given({
      ...{ kind, toAccountId: null, categoryId: categoryOf(of).id, amount: 100_00 },
      ...{ date: "2026-12-21", beforeCheck: false },
    })
    await app.saveEntry(rebate)
    await answer(app, { ...given({ paysBill: "2026-12-01" }), id: rebate.id, version: 1 })
    const { items } = await app.snapshot()
    const closed = items.find(({ item }) => item.name === "Payment B")
    expect(closed?.settlements).toMatchObject([{ result: "skipped" }])
  })

  describe("by the kind of the entry, and the side on which the loan is", () => {
    const [house, salary] = [categoryOf("House").id, categoryOf("Salary").id]
    const other = { categoryId: null, toAccountId: null }
    const out = { ...other, kind: "out", categoryId: house } as const
    const income = { ...other, kind: "in", categoryId: salary } as const
    const refund = { ...other, kind: "back", categoryId: house } as const
    const move = { ...other, kind: "move" } as const
    const kinds = [
      ["spending from the loan", { ...out, accountId: loan }],
      ["income of the loan", { ...income, accountId: loan }],
      ["a refund to the loan", { ...refund, accountId: loan }],
      ["a transfer from the loan", { ...move, accountId: loan, toAccountId: bank }],
      ["a transfer to the loan", { ...move, accountId: savings, toAccountId: loan }],
      ["a part of it from the loan to Ravi", { ...move, accountId: loan, toAccountId: ravi }],
      ["a part of it from the bank to Ravi", { ...move, accountId: bank, toAccountId: ravi }],
      ["spending from the bank", { ...out, accountId: bank }],
      ["income of the bank", { ...income, accountId: bank }],
      ["a refund to the bank", { ...refund, accountId: bank }],
      ["a transfer from the bank", { ...move, accountId: bank, toAccountId: savings }],
      ["a transfer to the bank", { ...move, accountId: savings, toAccountId: bank }],
    ] as const
    /** What is planned for yesterday, which a person has to say: the loan gives it, or takes it. */
    const plans = [
      ["a bill that the loan pays", { ...out, accountId: loan }],
      ["a transfer from the loan", { ...move, accountId: loan, toAccountId: savings }],
      ["what pays Ravi back", { ...move, accountId: loan, toAccountId: ravi }],
      ["a transfer to the loan", { ...move, accountId: savings, toAccountId: loan }],
      ["income of the loan", { ...income, accountId: loan }],
    ] as const
    const isBack = ({ toAccountId }: { toAccountId: string | null }) => toAccountId === ravi
    /** What pays Ravi back is told by what is open, and all else by its date. */
    const made = (app: MoneyApp, plan: (typeof plans)[number][1], entry: EntryInput) =>
      isBack(plan) ? app.saveEntry(entry) : answer(app, entry)
    const planned = ({ kind, ...sides }: (typeof plans)[number][1]) =>
      itemRow("From the loan", {
        ...(isBack(sides) && { since: 1 }),
        ...{ ...sides, entryKind: kind, amount: 200_00, startsOn: day, rule: { repeats: "once" } },
        label: kind === "out" ? "bill" : kind === "in" ? "income" : "move",
      })
    const opened = async (plan: (typeof plans)[number][1]) => {
      const start = startOf("Main bank", "2027-06-05")
      return openedOn(open, {
        ...start,
        items: start.items?.map((one) => (one.id === gift.id ? planned(plan) : one)) ?? [],
        settlements: isBack(plan)
          ? []
          : [settlementRow("From the loan", day, { result: "reopened" })],
        balanceChecks: (start.balanceChecks ?? []).map((one) =>
          one.accountId === ravi ? { ...one, amount: -500_00 } : one,
        ),
      })
    }
    it.each(plans)("lowers no figure once %s was made", async (_, plan) => {
      const app = await opened(plan)
      await app.assumeBills()
      const before = await says(app)
      const asked = made(app, plan, given({ ...plan, date: day }))
      // The loan was paid already on that day.
      if (plan.toAccountId === loan) return expect(asked).rejects.toThrow("Nothing is owed on it")
      await asked
      expect(least(await says(app), before)).toBeGreaterThanOrEqual(0)
      await app.assumeBills()
      expect(least(await says(app), before)).toBeGreaterThanOrEqual(0)
    })

    it.each(
      plans.slice(0, 2).flatMap(([what, plan]) =>
        kinds.flatMap(([was, old]) =>
          // Held by the last look at the loan, or after it, on the day of the gift, and today.
          (["2026-12-17", "2026-12-20", "2026-12-21", day, today] as const).flatMap((from) =>
            ([day, today] as const).flatMap((to) =>
              ([100_00, 200_00] as const).map((amount) => ({
                what,
                plan,
                was,
                old,
                amount,
                from,
                to,
              })),
            ),
          ),
        ),
      ),
    )(
      "A77: is as if $was of $amount on $from was deleted and $what entered on $to",
      async ({ plan, old, amount, from, to }) => {
        const entry = given({ ...old, amount, date: from, beforeCheck: from === "2026-12-20" })
        const notFor = [all, gift, more("Main bank")].map(({ id }) => id)
        const ends = async (isDeleted: boolean) => {
          const app = await opened(plan)
          await app.assumeBills()
          await app.saveEntry({ ...entry, notFor })
          await app.assumeBills()
          const now = given({ ...plan, date: to })
          if (isDeleted) {
            await app.removeEntry({ id: entry.id, version: 1 })
            await app.assumeBills()
            await answer(app, now)
          } else await answer(app, { ...now, id: entry.id, version: 1 })
          const said = await says(app)
          const soon = await left(app)
          await app.assumeBills()
          expect(await says(app)).toEqual(said)
          return { ...(await left(app)), soon }
        }
        expect(await ends(false)).toEqual(await ends(true))
      },
    )

    const changes = plans
      .slice(0, 3)
      .flatMap(([what, plan]) =>
        kinds.flatMap(([was, old]) =>
          ([100_00, 300_00] as const).map((amount) => ({ what, plan, was, old, amount })),
        ),
      )
    it.each(changes)(
      "lowers no figure once $was of $amount becomes $what, before the job has run or after",
      async ({ plan, old, amount }) => {
        const entry = given({ ...old, amount, date: "2026-12-21" })
        const notFor = [all, gift, more("Main bank")].map(({ id }) => id)
        const entered = async (hasRun: boolean) => {
          const app = await opened(plan)
          await app.assumeBills()
          await app.saveEntry({ ...entry, notFor })
          if (hasRun) await app.assumeBills()
          return app
        }
        const changed = async (hasRun: boolean) => {
          const app = await entered(hasRun)
          const kept = await says(app)
          await made(app, plan, { ...given({ ...plan }), id: entry.id, version: 1 })
          const now = await says(app)
          await app.assumeBills()
          expect(await says(app)).toEqual(now)
          return { kept, now }
        }
        const deleted = await entered(true)
        await deleted.removeEntry({ id: entry.id, version: 1 })
        const without = await says(deleted)

        // Neither less than with the old entry nor than without any, whichever is less.
        const { kept, now } = await changed(true)
        const lower = {
          tomorrow: Math.min(kept.tomorrow, without.tomorrow),
          before: Math.min(kept.before, without.before),
          after: Math.min(kept.after, without.after),
          days: kept.days.map((one, at) => Math.min(one, without.days[at] ?? 0)),
        }
        expect(least(now, lower)).toBeGreaterThanOrEqual(0)
        expect((await changed(false)).now).toEqual(now)
      },
    )
  })

  it("skips nothing that is planned for Savings, once Savings is checked", async () => {
    const start = startOf("Main bank", "2027-06-05", [
      transfer("One to Savings", "Bike loan", "Savings", 100_00),
      transfer("Two to Savings", "Bike loan", "Savings", 100_00),
    ])
    const names = ["One to Savings", "Two to Savings"]
    const app = await openedOn(open, {
      ...start,
      settlements: names.map((name) => settlementRow(name, day, { result: "reopened" })),
    })
    const about = { accountId: savings, amount: 9_100_00 }
    const snapshot = await app.snapshot()
    const rows = rowsFor(snapshot, about.accountId, about.amount)
    const said = Object.fromEntries(rows.map(({ name, happened }) => [name, happened]))
    const answers = { ...said, "One to Savings": true }
    await app.checkBalance(checkFor(snapshot, about, { answers }))
    const { items } = await app.snapshot()
    const waits = items.find(({ item }) => item.name === "Two to Savings")
    expect(waits?.settlements).toMatchObject([{ result: "reopened" }])
  })

  it("leaves a payment that waits, once a check of Savings says that Savings paid the loan", async () => {
    const start = startOf("Main bank", "2027-06-05", [
      transfer("From Savings", "Savings", "Bike loan", 200_00),
    ])
    const names = ["From Savings", "Payment B"]
    const app = await openedOn(open, {
      ...start,
      items: start.items?.filter(({ id }) => id !== gift.id && id !== all.id) ?? [],
      settlements: names.map((name) => settlementRow(name, day, { result: "reopened" })),
    })
    const about = { accountId: savings, amount: 8_800_00 }
    const answers = { "From Savings": true }
    await app.checkBalance(checkFor(await app.snapshot(), about, { answers }))
    const { items } = await app.snapshot()
    const waits = items.find(({ item }) => item.name === "Payment B")
    expect(waits?.settlements).toMatchObject([{ result: "reopened" }])
  })

  describe("A79: what pays Ravi back from the loan, and is a transfer of every month too", () => {
    /*
     * ₹200 go to Ravi from Savings each month, and what is open with him is planned from the loan.
     * ₹1,000 cleared the loan on the 23rd, so its payment of the 24th found nothing to pay.
     */
    const lived = async (isAssumed: boolean, planned: number, hasRun: boolean) => {
      const start = startOf("Main bank", day)
      const monthly = {
        ...transfer("Monthly to Ravi", "Savings", "Ravi", 200_00, "2026-12-21"),
        rule: { repeats: "month", every: 1, day: 21 } as const,
      }
      const back = {
        ...transfer("Back to Ravi", "Bike loan", "Ravi", planned, "2026-12-28"),
        since: 1,
      }
      const app = await openedOn(open, {
        ...start,
        items: [
          ...(start.items?.filter(({ id }) => id !== gift.id && id !== all.id) ?? []),
          ...[monthly, back],
        ],
        balanceChecks: (start.balanceChecks ?? []).map((one) =>
          one.accountId === ravi ? { ...one, amount: -planned } : one,
        ),
        settlements: isAssumed
          ? []
          : [settlementRow("Monthly to Ravi", "2026-12-21", { result: "reopened" })],
      })
      const notFor = ["Payment B", "Loan payment"].map(idOf)
      const cleared = { accountId: bank, toAccountId: loan, amount: 1_000_00 }
      await app.saveEntry({ ...given({ ...cleared, date: "2026-12-23" }), notFor })
      if (hasRun) await app.assumeBills()
      return app
    }
    /** A bill that the loan pays, which the app takes as paid. */
    const monthlyOf = (one: NonNullable<Start["items"]>[number]) => ({
      ...one,
      ...({ entryKind: "out", label: "bill", toAccountId: null } as const),
      categoryId: categoryOf("House").id,
    })
    const settles = {
      ...({ itemId: idOf("Monthly to Ravi"), date: "2026-12-21", result: "paid" } as const),
    } as const
    const cases = [true, false].flatMap((hasRun) =>
      [200_00, 300_00].flatMap((planned) =>
        [day, today].map((date) => ({ hasRun, planned, date })),
      ),
    )

    it.each(cases)(
      "is as if it was entered for the plan alone: job $hasRun, $planned planned, on $date",
      async ({ hasRun, planned, date }) => {
        const entry = given({ toAccountId: ravi, date })
        const app = await lived(false, planned, hasRun)
        const before = await says(app)
        await app.settle({ ...settles, entry })
        const now = await says(app)
        expect(least(now, before)).toBeGreaterThanOrEqual(0)
        await app.assumeBills()
        expect(await says(app)).toEqual(now)

        const alone = await lived(false, planned, hasRun)
        await alone.saveEntry({ ...entry, notFor: [settles.itemId] })
        // The other one waits still, from Savings, on which no payment of the loan depends.
        const { items } = await alone.snapshot()
        const loanOf = (all: typeof items) =>
          all
            .filter(({ item }) => item.toAccountId === loan)
            .map((one) => one.settlements.map(({ date, result }) => [date, result]))
        expect(loanOf((await app.snapshot()).items)).toEqual(loanOf(items))
      },
    )

    it.each(cases)(
      "is the same in the place of what the app took as made: job $hasRun, $planned planned, on $date",
      async ({ hasRun, planned, date }) => {
        const entry = given({ toAccountId: ravi, date })
        const answered = await lived(true, planned, hasRun)
        const before = await says(answered)
        await answered.settle({ ...settles, entry })
        const now = await says(answered)
        // Savings has not paid him after all, so the next payment, in January, takes what the loan gave.
        expect(least({ ...now, days: [] }, { ...before, days: [] })).toBeGreaterThanOrEqual(0)
        await answered.assumeBills()
        expect(await says(answered)).toEqual(now)

        // The one that the app took as made, with another payer in the list of entries.
        const changed = await lived(true, planned, true)
        const made = (await changed.rows("transactions")).find(
          ({ itemId }) => itemId === settles.itemId,
        )
        if (made === undefined) throw new Error("not made")
        await changed.saveEntry({ ...entry, id: made.id, version: made.version })
        await changed.assumeBills()
        expect(await says(changed)).toEqual(now)
      },
    )

    it.each(
      [true, false].flatMap((hasRun) =>
        (["2026-12-22", "2026-12-23", day, today] as const).flatMap((date) =>
          [100_00, 200_00, 300_00].map((amount) => ({ hasRun, date, amount })),
        ),
      ),
    )(
      "A80: an answer is as a change of what the app took as given: job $hasRun, $amount on $date",
      async ({ hasRun, date, amount }) => {
        // Cleared on the 22nd, so the payment of the 23rd found nothing. The bill of the 24th is assumed.
        const ends = async (isAnswer: boolean, isFirst: boolean) => {
          const start = startOf("Main bank", "2026-12-23")
          const app = await openedOn(open, {
            ...start,
            items: (start.items ?? [])
              .filter(({ id }) => id !== all.id && id !== idOf("Payment B"))
              .map((one) => (one.id === gift.id ? monthlyOf(one) : one)),
          })
          const cleared = { accountId: bank, toAccountId: loan, amount: 1_000_00 }
          await app.saveEntry({
            ...given({ ...cleared, date: "2026-12-22" }),
            notFor: [idOf("Loan payment")],
          })
          if (isFirst) await app.assumeBills()
          const before = await says(app)
          const house = {
            toAccountId: null,
            kind: "out",
            categoryId: categoryOf("House").id,
          } as const
          const entry = given({ ...house, date, amount })
          if (isAnswer) await answer(app, entry)
          else {
            const made = (await app.rows("transactions")).find(({ itemId }) => itemId === gift.id)
            if (made === undefined) throw new Error("not made")
            await app.saveEntry({ ...entry, id: made.id, version: made.version })
          }
          const now = await says(app)
          if (amount <= 200_00) expect(now.tomorrow).toBeGreaterThanOrEqual(before.tomorrow)
          const soon = await left(app)
          await app.assumeBills()
          expect(await says(app)).toEqual(now)
          return { ...(await left(app)), soon }
        }
        expect(await ends(true, hasRun)).toEqual(await ends(false, true))
      },
    )

    it.each(["another friend", "a planned transfer"])(
      "A81: is as if it was entered anew when it paid Ravi back before, and now is for %s",
      async (what) => {
        // Both friends are to get ₹200 from the loan. Its payment was opened again, so it waits.
        const ends = async (isDeleted: boolean) => {
          const start = startOf("Main bank", day)
          const back = (name: string) => ({
            ...transfer(`Back to ${name}`, "Bike loan", name, 200_00, "2026-12-28"),
            since: 1,
          })
          const app = await openedOn(open, {
            ...start,
            accounts: [...(start.accounts ?? []), personRow("Meena")],
            items: [
              ...(start.items ?? []).filter(({ label }) => label === "loan"),
              ...[back("Ravi"), back("Meena"), { ...gift, toAccountId: savings }],
            ],
            balanceChecks: [
              ...(start.balanceChecks ?? []).filter(({ accountId }) => accountId !== ravi),
              ...["Ravi", "Meena"].map((name) =>
                checkRow(name, -200_00, { date: "2026-12-20", checkedAt: 1 }),
              ),
            ],
            transactions: [
              entryRow("Cleared", {
                ...{ kind: "move", accountId: bank, toAccountId: loan, categoryId: null },
                ...{ amount: 1_000_00, date: "2026-12-22" },
              }),
              entryRow("Gift", {
                ...{ kind: "move", accountId: loan, toAccountId: ravi, categoryId: null },
                ...{ amount: 200_00, date: "2026-12-23", personSince: 2 },
              }),
            ],
            settlements: ["Loan payment", "From the loan"].map((name) =>
              settlementRow(name, day, { result: "reopened" }),
            ),
          })
          const id = idOf("Gift")
          const isFriend = what === "another friend"
          const now = given({ toAccountId: isFriend ? idOf("Meena") : savings, date: "2026-12-23" })
          const make = (entry: EntryInput) => (isFriend ? app.saveEntry(entry) : answer(app, entry))
          if (isDeleted) {
            await app.removeEntry({ id, version: 1 })
            await app.assumeBills()
            await make(now)
          } else await make({ ...now, id, version: 1 })
          const soon = await left(app)
          await app.assumeBills()
          return { ...(await left(app)), soon }
        }
        expect(await ends(false)).toEqual(await ends(true))
      },
    )

    it("leaves a payment that waits, once what the app took as given is said to be so", async () => {
      const start = startOf("Main bank", "2027-06-05")
      const app = await openedOn(open, {
        ...start,
        items: (start.items ?? []).map((one) => (one.id === gift.id ? monthlyOf(one) : one)),
        settlements: [settlementRow("Payment B", day, { result: "reopened" })],
      })
      await app.assumeBills()
      const dates = async () =>
        (await app.snapshot()).items
          .filter(({ item }) => item.id !== gift.id)
          .map(({ settlements }) => settlements)
      const [before, settled] = [await says(app), await dates()]
      expect(settled.flat().map(({ result }) => result)).toContain("reopened")
      await answer(
        app,
        given({ toAccountId: null, kind: "out", categoryId: categoryOf("House").id }),
      )
      expect(await says(app)).toEqual(before)
      expect(await dates()).toEqual(settled)
    })

    it("closes nothing for what nobody planned, also when a friend was paid a part before", async () => {
      const start = startOf("Main bank", day)
      const back = {
        ...transfer("Back to Ravi", "Bike loan", "Ravi", 200_00, "2026-12-28"),
        since: 1,
      }
      const app = await openedOn(open, {
        ...start,
        items: [...(start.items ?? []).filter(({ label }) => label === "loan"), back],
        balanceChecks: (start.balanceChecks ?? []).map((one) =>
          one.accountId === ravi ? { ...one, amount: -200_00 } : one,
        ),
        transactions: [
          entryRow("A part", {
            ...{ kind: "move", accountId: bank, toAccountId: ravi, categoryId: null },
            ...{ amount: 100_00, date: "2026-12-22", personSince: 2 },
          }),
          entryRow("Cleared", {
            ...{ kind: "move", accountId: bank, toAccountId: loan, categoryId: null },
            ...{ amount: 1_000_00, date: "2026-12-22" },
          }),
        ],
      })
      const { items } = await app.snapshot()
      expect(items.find(({ item }) => item.id === back.id)?.item.amount).toBe(100_00)
      await app.saveEntry(given({ toAccountId: savings, date: "2026-12-23" }))
      const { items: now } = await app.snapshot()
      expect(now.flatMap(({ settlements }) => settlements.map(({ result }) => result))).toEqual([])
    })

    it("closes one for more than the app took as given, by an answer as in the list", async () => {
      const ends = async (isAnswer: boolean) => {
        // Payment A and Payment B take all by then, and Payment C finds nothing.
        const last = transfer("Payment C", "Main bank", "Bike loan", 300_00)
        const start = startOf("Main bank", "2027-06-05", [last])
        const app = await openedOn(open, {
          ...start,
          items: start.items?.map((one) => (one.id === gift.id ? monthlyOf(one) : one)) ?? [],
        })
        await app.assumeBills()
        const made = (await app.rows("transactions")).find(({ itemId }) => itemId === gift.id)
        if (made === undefined) throw new Error("not made")
        const more = given({
          toAccountId: null,
          kind: "out",
          categoryId: categoryOf("House").id,
          amount: 300_00,
        })
        if (isAnswer) await answer(app, more)
        else await app.saveEntry({ ...more, id: made.id, version: made.version })
        const soon = await left(app)
        await app.assumeBills()
        const { items } = await app.snapshot()
        const closed = items.filter(({ settlements }) =>
          settlements.some(({ result }) => result === "skipped"),
        )
        expect(closed.map(({ item }) => item.name)).toEqual(["Payment C"])
        return { ...(await left(app)), soon }
      }
      expect(await ends(true)).toEqual(await ends(false))
    })

    it("closes nothing in the place of what the loan gave already", async () => {
      // The loan pays Ravi each month as well, so the entry is no more than the app took as made.
      const start = startOf("Main bank", day)
      const monthly = transfer("Monthly to Ravi", "Bike loan", "Ravi", 200_00, "2026-12-21")
      const back = {
        ...transfer("Back to Ravi", "Bike loan", "Ravi", 300_00, "2026-12-28"),
        since: 1,
      }
      const app = await openedOn(open, {
        ...start,
        items: [
          ...(start.items?.filter(({ id }) => id !== gift.id && id !== all.id) ?? []),
          ...[monthly, back],
        ],
        balanceChecks: (start.balanceChecks ?? []).map((one) =>
          one.accountId === ravi ? { ...one, amount: -500_00 } : one,
        ),
      })
      await app.assumeBills()
      const before = (await app.snapshot()).items.map(({ settlements }) => settlements.length)
      await app.settle({ ...settles, entry: given({ toAccountId: ravi, date: "2026-12-21" }) })
      expect((await app.snapshot()).items.map(({ settlements }) => settlements.length)).toEqual(
        before,
      )
    })
  })

  describe("A78: once an entry changes that paid a plan of long ago", () => {
    /*
     * ₹100 went to Savings from the loan in October, as planned, and the payments of October and
     * November took ₹200 each. The rest was cleared on the 23rd of December, so its payment of the 24th
     * found nothing to pay. A plan that is over is among the facts for 62 days, up to October 24th.
     */
    const plans = [
      ["the loan", "Bike loan", "2026-10-23"],
      ["the loan", "Bike loan", "2026-10-24"],
      ["the bank", "Main bank", "2026-10-23"],
      ["the bank", "Main bank", "2026-10-24"],
    ] as const
    const lived = async (from: string, due: DateKey) => {
      const look = { date: "2026-10-20", checkedAt: 1 } as const
      const plan = transfer("Planned", from, "Savings", 100_00, due)
      const start = startOf("Main bank", "2026-10-24")
      const app = await open({
        ...start,
        items: [
          plan,
          ...(start.items ?? [])
            .filter(({ label }) => label === "loan")
            .map((one) => ({ ...one, amount: 200_00 })),
        ],
        balanceChecks: start.balanceChecks?.map((one) => ({ ...one, ...look })) ?? [],
      })
      const goTo = (date: DateKey) => {
        app.clock.today = date
        app.clock.now = Date.parse(`${date}T06:30:00Z`)
      }
      const made = given({ toAccountId: savings, amount: 100_00, date: "2026-10-23" })
      const settles = { itemId: plan.id, date: due, result: "paid" } as const
      goTo("2026-10-23")
      await app.settle({ ...settles, entry: made })
      for (const date of ["2026-10-25", "2026-11-25"] as const) {
        goTo(date)
        await app.assumeBills()
      }
      goTo("2026-12-23")
      await app.saveEntry({
        ...given({ accountId: bank, toAccountId: loan, amount: 700_00, date: "2026-12-23" }),
        notFor: [idOf("Loan payment")],
      })
      goTo(today)
      await app.assumeBills()
      return { app, made, settles }
    }

    it.each(plans)(
      "is as if it was entered anew, planned from %s (%s) for %s",
      async (_, from, due) => {
        const ends = async (how: "changed" | "answered" | "deleted") => {
          const { app, made, settles } = await lived(from, due)
          const more = { ...made, amount: 200_00 }
          if (how === "changed") await app.saveEntry({ ...more, version: 1 })
          else if (how === "answered")
            await app.settle({ ...settles, entry: { ...more, version: 1 } })
          else {
            await app.removeEntry({ id: made.id, version: 1, bill: "reopened" })
            await app.assumeBills()
            await app.settle({ ...settles, entry: { ...more, id: newId() } })
          }
          const soon = await left(app)
          await app.assumeBills()
          return { ...(await left(app)), soon }
        }
        const deleted = await ends("deleted")
        expect(await ends("changed")).toEqual(deleted)
        expect(await ends("answered")).toEqual(deleted)
      },
    )

    it.each(plans.slice(0, 2))(
      "is shown as it is stored, planned from %s (%s) for %s",
      async (_, from, due) => {
        const { app, made, settles } = await lived(from, due)
        const before: Entry = { ...typed(app, made), itemId: settles.itemId }
        const entry = { ...before, amount: 200_00 }
        const shown = withPaid(await app.snapshot(), {
          ...{ entry, before, match: null, paysBill: undefined },
        })
        await app.saveEntry({ ...made, amount: 200_00, version: 1 })
        expect(await says(app)).toEqual(said(shown))
      },
    )

    it.each(plans)(
      "has all as it was after Undo, planned from %s (%s) for %s",
      async (_, from, due) => {
        const { app, made } = await lived(from, due)
        const before = await says(app)
        const saved = await app.saveEntry({ ...made, amount: 200_00, version: 1 })
        await app.undo(saved)
        await app.assumeBills()
        expect(await says(app)).toEqual(before)
      },
    )
  })

  describe("A75: once an entry changes that went to Ravi from the loan", () => {
    /*
     * ₹200 are planned from the loan to Ravi, and ₹100 went there on the 21st, before that was said or
     * after it. ₹1,100 cleared the loan on the 23rd, so its payment of the 24th found nothing to pay.
     */
    const old = given({ toAccountId: ravi, amount: 100_00, date: "2026-12-21" })
    const cleared = given({ accountId: bank, toAccountId: loan, amount: 1_100_00 })
    const at = (date: DateKey) => Date.parse(`${date}T06:30:00Z`)
    const goTo = (app: MoneyApp, date: DateKey) => {
      app.clock.today = date
      app.clock.now = at(date)
    }
    const lived = async (isOfPlan: boolean, older: Start["items"] = [], planned = 200_00) => {
      const start = startOf("Main bank", day)
      const plan = { ...transfer("Back to Ravi", "Bike loan", "Ravi", 200_00, "2026-12-28") }
      const app = await openedOn(open, {
        ...start,
        items: [
          ...(start.items?.filter(({ label }) => label === "loan") ?? []),
          { ...plan, since: at(isOfPlan ? "2026-12-20" : "2026-12-22") },
          ...older,
        ],
        balanceChecks: (start.balanceChecks ?? []).map((one) =>
          one.accountId === ravi ? { ...one, amount: -500_00 } : one,
        ),
      })
      goTo(app, "2026-12-21")
      await app.saveEntry(old)
      if (planned !== plan.amount) {
        goTo(app, "2026-12-22")
        const row = (await app.rows("items")).find(({ id }) => id === plan.id)
        if (row === undefined) throw new Error("no plan")
        await app.saveItem({ ...formOf(row, "2026-12-22"), amount: planned })
      }
      goTo(app, "2026-12-23")
      await app.saveEntry({ ...cleared, date: "2026-12-23", notFor: [idOf("Loan payment")] })
      goTo(app, today)
      await app.assumeBills()
      return app
    }
    const isSkipped = async (app: MoneyApp) => {
      const { items } = await app.snapshot()
      const monthly = items.find(({ item }) => item.name === "Loan payment")
      return monthly?.settlements.some(({ result }) => result === "skipped")
    }

    it.each([
      ["its note, before the plan", false, { note: "For the tickets" }, false],
      ["its note, as a part of the plan", true, { note: "For the tickets" }, false],
      ["to more, before the plan", false, { amount: 150_00 }, false],
      ["to more, as a part of the plan", true, { amount: 150_00 }, true],
      ["to less, before the plan", false, { amount: 50_00 }, false],
      ["to less, as a part of the plan", true, { amount: 50_00 }, false],
      ["to a later day, as a part of the plan", true, { date: day }, false],
      // Cleared by the same payment, so nothing takes more than before.
      ["to an earlier day, as a part of the plan", true, { date: "2026-12-20" }, false],
    ] as const)(
      "closes a payment only for what is planned: %s",
      async (_, isOfPlan, to, closes) => {
        const app = await lived(isOfPlan)
        const before = await says(app)
        await app.saveEntry({ ...old, ...to, version: 1 })
        expect(await isSkipped(app)).toBe(closes)
        if ("note" in to) expect(await says(app)).toEqual(before)
      },
    )

    it("closes nothing for a plan that it does not pay, though it paid an older one", async () => {
      const first = transfer("First to Ravi", "Savings", "Ravi", 100_00, "2026-12-27")
      const app = await lived(false, [{ ...first, since: at("2026-12-20") }])
      await app.saveEntry({ ...old, amount: 150_00, version: 1 })
      expect(await isSkipped(app)).toBe(false)
    })

    it("closes nothing for a plan that was said anew since it was paid", async () => {
      const app = await lived(true, [], 300_00)
      await app.saveEntry({ ...old, amount: 150_00, version: 1 })
      expect(await isSkipped(app)).toBe(false)
    })

    it("closes one for more of what the loan gave for a date, said in the list of entries", async () => {
      const app = await openedOn(open, startOf("Main bank", day))
      goTo(app, "2026-12-21")
      const part = {
        ...given({ amount: 100_00, date: "2026-12-21" }),
        paysBill: "2026-12-01" as const,
      }
      await answer(app, part)
      goTo(app, "2026-12-23")
      const notFor = [all.id, idOf("Payment B"), idOf("Loan payment")]
      await app.saveEntry({ ...cleared, date: "2026-12-23", notFor })
      goTo(app, today)
      await app.assumeBills()
      const { tomorrow, before, after } = await says(app)
      await app.saveEntry({ ...part, amount: 200_00, version: 1 })
      expect(await isSkipped(app)).toBe(true)
      // The next payment, in January, takes what the loan gave more.
      expect(await says(app)).toMatchObject({ tomorrow, before, after })
    })

    it("closes nothing for a plan with a friend with whom nothing is open any more", async () => {
      const start = startOf("Main bank", day)
      const back = {
        ...transfer("Back to Ravi", "Bike loan", "Ravi", 200_00),
        since: at("2026-12-20"),
      }
      const app = await openedOn(open, {
        ...start,
        items: [...(start.items?.filter(({ id }) => id !== gift.id) ?? []), back],
        balanceChecks: (start.balanceChecks ?? []).map((one) =>
          one.accountId === ravi ? { ...one, amount: 0 } : one,
        ),
      })
      await app.assumeBills()
      await app.saveEntry(given({ toAccountId: ravi, amount: 100_00 }))
      expect(await isSkipped(app)).toBe(false)
    })

    it("closes nothing for an entry from before the last look at the loan", async () => {
      const app = await openedOn(open, startOf("Main bank", day))
      await app.assumeBills()
      const before = await says(app)
      const late = { date: "2026-12-20", beforeCheck: true, paysBill: "2026-12-01" } as const
      await answer(app, given(late))
      expect(await isSkipped(app)).toBe(false)
      expect(least(await says(app), before)).toBeGreaterThanOrEqual(0)
    })

    it.each(
      [true, false].flatMap((isOfPlan) =>
        [{ note: "For the tickets" }, { date: "2026-12-20" as const }].map((to) => ({
          isOfPlan,
          to,
        })),
      ),
    )(
      "has the loan right once what cleared it is corrected, after $to: $isOfPlan",
      async ({ isOfPlan, to }) => {
        const correct = async (isChanged: boolean) => {
          const app = await lived(isOfPlan)
          if (isChanged) await app.saveEntry({ ...old, ...to, version: 1 })
          await app.saveEntry({ ...cleared, date: "2026-12-23", amount: 300_00, version: 1 })
          await app.assumeBills()
          return says(app)
        }
        expect(await correct(true)).toEqual(await correct(false))
      },
    )
  })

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
      const start = startOf("Main bank", "2027-06-05")
      const app = await openedOn(open, {
        ...start,
        items: [
          ...(start.items ?? []).filter(({ id }) => id !== all.id && id !== gift.id),
          { ...gift, toAccountId: savings },
        ],
        settlements: [settlementRow("From the loan", day, { result: "reopened" })],
      })
      const entry = given({ accountId: bank, toAccountId: loan })
      const paid = idOf("Payment B")
      await app.settle({ itemId: paid, date: day, result: "paid", entry })
      const answers = { "From the loan": false }
      const about = { accountId: loan, amount: 500_00 }
      await app.checkBalance(checkFor(await app.snapshot(), about, { answers }))
      await answer(app, { ...entry, version: 1, accountId: loan, toAccountId: savings, bill })
      const { accounts, items } = await app.snapshot()
      const held = (id: string) => accounts.find(({ account }) => account.id === id)?.balance
      expect([held(loan), held(savings)]).toEqual([500_00, 9_200_00])
      const known = items.find(({ item }) => item.id === paid)?.settlements
      if (bill === "reopened") expect(known).toMatchObject([{ result: "reopened" }])
      else expect(known?.some(({ result }) => result === "paid") ?? false).toBe(false)
    },
  )

  /**
   * ₹500 went to the loan for a payment of each month that has ended since, and the loan owes nothing.
   * Somebody says that they went the other way, as was planned for the 26th.
   */
  const paidOnce = async (
    {
      paid,
      isEnded,
      saved = 0,
      looked = today,
    }: { paid: DateKey; isEnded: boolean; saved?: number; looked?: DateKey },
    more: Partial<Start> = {},
  ) => {
    const look = { date: looked, checkedAt: Date.parse(`${looked}T06:00:00Z`) }
    const sides = { accountId: bank, toAccountId: loan, amount: 500_00 }
    const old = entryRow("Paid", {
      ...{ ...sides, kind: "move", categoryId: null, date: paid, itemId: idOf("Loan payment") },
    })
    const start = startOf("Main bank", paid)
    const app = await openedOn(open, {
      ...{ ...start, ...more },
      accounts: [...(start.accounts ?? []), ...(more.accounts ?? [])],
      balanceChecks: [
        ...(start.balanceChecks ?? []).map((one) => ({
          ...{ ...one, ...look },
          amount: one.accountId === bank ? 20_000_00 : one.accountId === savings ? saved : 0,
        })),
        ...(more.balanceChecks ?? []),
      ],
      items: [
        itemRow("Loan payment", {
          ...{ ...sides, entryKind: "move", label: "loan", rateBps: 0, startsOn: paid },
          ...(isEnded && { status: "ended", endsOn: today }),
        }),
        { ...transfer("Lent", "Bike loan", "Main bank", 500_00, "2026-12-26"), id: gift.id },
        ...(more.items ?? []),
      ],
      transactions: [old, ...(more.transactions ?? [])],
      settlements: [
        settlementRow("Loan payment", paid, { transactionId: old.id, pastSettled: true }),
        ...(paid === "2026-10-25"
          ? [settlementRow("Loan payment", "2026-11-25", { result: "skipped", pastSettled: true })]
          : []),
        ...(more.settlements ?? []),
      ],
    })
    const pays = { itemId: gift.id, date: "2026-12-26", result: "paid" } as const
    const now = given({ toAccountId: bank, amount: 500_00, date: today })
    return { app, old, pays, now, entry: { ...now, id: old.id, version: 1 } }
  }
  const tomorrow = async (app: MoneyApp) => {
    Object.assign(app.clock, { today: "2026-12-26", now: Date.parse("2026-12-26T06:30:00Z") })
    await app.assumeBills()
  }

  it.each(
    [true, false].flatMap((isEnded) =>
      (["reopened", "skipped"] as const).flatMap((bill) =>
        (["2026-11-25", "2026-10-25"] as const).map((paid) => ({ isEnded, bill, paid })),
      ),
    ),
  )(
    "A91: is as if it was entered anew when what it had paid on $paid is $bill, ended: $isEnded",
    async ({ bill, ...plan }) => {
      const ends = async (isDeleted: boolean) => {
        const { app, old, pays, now, entry } = await paidOnce(plan)
        await app.assumeBills()
        if (isDeleted) {
          await app.removeEntry({ id: old.id, version: 1, bill })
          await app.assumeBills()
          await app.settle({ ...pays, entry: now })
        } else await app.settle({ ...pays, entry: { ...entry, bill } })
        const soon = await left(app)
        await app.assumeBills()
        const then = await left(app)
        await tomorrow(app)
        return { soon, then, next: await left(app) }
      }
      const changed = await ends(false)
      expect(changed).toEqual(await ends(true))
      // Nobody has said anything about today, so that payment goes on and is counted on.
      if (plan.isEnded && bill === "reopened") expect(changed.soon.tomorrow).toBe(10_000_00)
    },
  )

  it("stores such a change once, and Undo brings back every row, before the job has run", async () => {
    const waiting = { ...transfer("Fee", "Main bank", "Savings", 40_00), startsOn: day }
    const { app, pays, entry } = await paidOnce(
      { paid: "2026-11-25", isEnded: true },
      { items: [waiting] },
    )
    const [before, revision] = [await storedRows(app), await app.revision()]
    const sent = { ...pays, entry: { ...entry, bill: "reopened" as const } }

    const saved = await app.settle(sent)
    expect(await app.revision()).toBe(revision + 1)
    expect((await app.changes.find(saved.changeId ?? ""))?.label).toBe("Main bank")
    const stored = await storedRows(app)
    // What time had done by then is stored with it.
    expect((await app.rows("transactions")).map(({ itemId }) => itemId)).toContain(waiting.id)

    expect((await app.settle(sent)).changeId).toBeNull()
    expect(await storedRows(app)).toEqual(stored)
    expect(await app.revision()).toBe(revision + 1)

    await app.undo(saved)
    expect(await storedRows(app)).toEqual(before)
  })

  it.each([
    ["its note", bank, { note: "For the tickets" }],
    ["its amount", bank, { amount: 400_00 }],
    ["its day", bank, { date: "2026-12-22" }],
    ["the account that it is from", bank, { accountId: savings }],
    ["its note, once the loan had given it", loan, { note: "For the tickets" }],
    ["its amount, once the loan had given it", loan, { amount: 400_00 }],
  ] as const)(
    "changes just the entry when that is %s, and leaves to the job what is due",
    async (_, accountId, change) => {
      const waiting = transfer("Fee", "Main bank", "Savings", 40_00)
      const toAccountId = card
      const old = { ...typedToday(accountId, toAccountId), notForBill: true }
      const { app } = await paidOnce(
        { paid: "2026-11-25", isEnded: true, looked: "2026-12-20" },
        { items: [waiting], transactions: [old] },
      )
      const [before, revision] = [await app.rows("transactions"), await app.revision()]
      const { id, version } = old
      const same = given({ id, version, accountId, amount: 500_00, date: today, paysBill: null })
      await app.saveEntry({ ...same, ...change })
      expect(await app.revision()).toBe(revision + 1)
      const after = await app.rows("transactions")
      expect(after.find((row) => row.id === id)).toMatchObject({ ...change, version: 2 })
      const others = (rows: typeof before) => rows.filter((row) => row.id !== id)
      expect(others(after)).toEqual(others(before))
      // The job had this to do before the change, and has it still.
      await app.assumeBills()
      expect((await app.rows("transactions")).some((row) => row.itemId === waiting.id)).toBe(true)
    },
  )

  it("refuses such a change of an entry that was changed since, and stores nothing", async () => {
    const { app, pays, entry } = await paidOnce({ paid: "2026-11-25", isEnded: true })
    const notFor = [idOf("Loan payment"), gift.id]
    const own = { accountId: bank, toAccountId: loan, date: "2026-11-25" as const, notFor }
    await app.saveEntry({ ...entry, ...own, note: "For the tickets" })
    const [before, revision] = [await storedRows(app), await app.revision()]
    const sent = { ...pays, entry: { ...entry, bill: "reopened" as const } }
    await expect(app.settle(sent)).rejects.toMatchObject({ code: "conflict" })
    expect(await storedRows(app)).toEqual(before)
    expect(await app.revision()).toBe(revision)
  })

  /** An entry of this morning that paid nothing, and then turns out to be what the loan gave. */
  const typedToday = (accountId: string, toAccountId: string) =>
    entryRow("Put by", {
      ...{ kind: "move", accountId, toAccountId, amount: 500_00, date: today, categoryId: null },
      enteredAt: Date.parse(`${today}T06:20:00Z`),
    })

  it("asks once which goal such a change takes from, and stores nothing before that", async () => {
    // Savings hold ₹800 for two goals. ₹500 of them were not put there after all.
    const put = typedToday(bank, savings)
    const [bike, trip] = [
      goalRow("Bike", { opening: 500_00 }),
      goalRow("Trip", { opening: 300_00, position: 1 }),
    ]
    const ends = async (isDeleted: boolean) => {
      const { app, pays, now } = await paidOnce(
        { paid: "2026-11-25", isEnded: true, saved: 300_00 },
        { goals: [bike, trip], transactions: [put] },
      )
      const { id, version } = put
      const send = async (fromGoals?: FromGoal[]) => {
        if (!isDeleted) return app.settle({ ...pays, entry: { ...now, id, version }, fromGoals })
        await app.removeEntry({ id, version, fromGoals })
        return app.settle({ ...pays, entry: now })
      }
      const [before, revision] = [await storedRows(app), await app.revision()]
      await expect(send()).rejects.toMatchObject({ code: "goals" })
      expect(await storedRows(app)).toEqual(before)
      expect(await app.revision()).toBe(revision)
      const from = [
        { goalId: bike.id, was: 500_00, amount: 400_00 },
        { goalId: trip.id, was: 300_00, amount: 100_00 },
      ]
      const saved = await send(from)
      const holds = Object.fromEntries(
        (await app.lists()).goals.map((one) => [one.name, one.holds]),
      )
      expect(holds).toEqual({ Bike: 100_00, Trip: 200_00 })
      const then = await left(app)
      if (!isDeleted) {
        expect(await app.revision()).toBe(revision + 1)
        await app.undo(saved)
        expect(await storedRows(app)).toEqual(before)
      }
      return then
    }
    expect(await ends(false)).toEqual(await ends(true))
  })

  it("lets another loan be paid once such a change takes away what had paid it", async () => {
    // ₹500 cleared the loan for the car, so its payment of the 24th found nothing to pay.
    const car = accountRow("Car loan", { position: 9, typeId: typeOf("Loan").id })
    const put = { ...typedToday(bank, car.id), date: "2026-12-22" as const }
    const monthly = {
      ...transfer("Car payment", "Main bank", "Car loan", 500_00),
      ...{
        label: "loan" as const,
        rateBps: 0,
        rule: { repeats: "month", every: 1, day: 24 } as const,
      },
    }
    const ends = async (isDeleted: boolean) => {
      const { app, pays, now, entry } = await paidOnce(
        { paid: "2026-11-25", isEnded: true },
        {
          ...{ accounts: [car], items: [monthly], transactions: [put] },
          balanceChecks: [checkRow("Car loan", -500_00, { date: "2026-12-20", checkedAt: 1 })],
        },
      )
      await app.assumeBills()
      if (isDeleted) {
        await app.removeEntry({ id: put.id, version: 1 })
        await app.assumeBills()
        await app.settle({ ...pays, entry: now })
      } else await app.settle({ ...pays, entry: { ...entry, id: put.id } })
      const paid = (await app.rows("transactions")).filter(({ itemId }) => itemId === monthly.id)
      expect(paid).toMatchObject([{ amount: 500_00, date: day, assumed: true }])
      return left(app)
    }
    expect(await ends(false)).toEqual(await ends(true))
  })

  it.each([
    [null, "2026-11-15"],
    ["2026-12-01", "2026-11-15"],
    // An older bill, which was taken as paid in November.
    ["2026-11-01", "2026-10-15"],
  ] as const)(
    "is as if it was entered anew when it becomes a transfer to a card, for the bill: %s",
    async (paysBill, lookedOn) => {
      const put = { ...typedToday(bank, savings), amount: 200_00 }
      const ends = async (isDeleted: boolean) => {
        const start = startOf("Main bank", "2027-06-05")
        const app = await openedOn(open, {
          ...{ ...start, transactions: [put] },
          balanceChecks: (start.balanceChecks ?? []).map((one) =>
            one.accountId === card ? { ...one, date: lookedOn } : one,
          ),
          // Not planned for this day any more, but for the next.
          items: (start.items ?? []).map((one) =>
            one.id === gift.id ? { ...one, startsOn: "2026-12-26" } : one,
          ),
        })
        await app.assumeBills()
        const pays = { itemId: gift.id, date: "2026-12-26", result: "paid" } as const
        const entry = given({ date: today, paysBill })
        if (isDeleted) {
          await app.removeEntry({ id: put.id, version: 1 })
          await app.assumeBills()
          await app.settle({ ...pays, entry })
        } else await app.settle({ ...pays, entry: { ...entry, id: put.id, version: 1 } })
        return left(app)
      }
      expect(await ends(false)).toEqual(await ends(true))
    },
  )

  it("goes on paying its date when it was from the loan and not from the bank", async () => {
    const start = startOf("Main bank", "2027-06-05")
    const entry = given({ accountId: bank, paysBill: "2026-12-01" })
    const ends = async (isDeleted: boolean) => {
      const app = await openedOn(open, start)
      await answer(app, entry)
      await app.assumeBills()
      const right = { ...entry, accountId: loan }
      if (isDeleted) {
        await app.removeEntry({ id: entry.id, version: 1, bill: "reopened" })
        await app.assumeBills()
        await answer(app, right)
      } else await app.saveEntry({ ...right, version: 1 })
      const { items } = await app.snapshot()
      const dates = items.find(({ item }) => item.id === gift.id)?.settlements
      expect(dates).toMatchObject([{ date: day, result: "paid", transactionId: entry.id }])
      return left(app)
    }
    expect(await ends(false)).toEqual(await ends(true))
  })

  it.each([
    [day, "2026-12-20"],
    // The day of what the entry had paid until then, which was another plan.
    ["2026-11-25", "2026-11-20"],
  ] as const)(
    "takes the place of what the job takes as given for %s, whether it has run or not",
    async (due, looked) => {
      const plan = transfer("For Savings", "Bike loan", "Savings", 500_00, due)
      // Of another loan, which the job pays between the two when they are done by hand.
      const car = accountRow("Car loan", { position: 9, typeId: typeOf("Loan").id })
      const owed = checkRow("Car loan", -100_00, { date: "2026-12-20", checkedAt: 1 })
      const payment = transfer("Car payment", "Main bank", "Car loan", 100_00)
      const ends = async (how: "at once" | "after the job" | "deleted") => {
        const { app, old, entry } = await paidOnce(
          { paid: "2026-11-25", isEnded: false, looked },
          { accounts: [car], balanceChecks: [owed], items: [plan, payment] },
        )
        const itsOwn = async () =>
          (await app.rows("transactions")).filter(({ itemId }) => itemId === plan.id)
        if (how !== "at once") {
          await app.assumeBills()
          expect(await itsOwn()).toMatchObject([{ assumed: true }])
        }
        const pays = { itemId: plan.id, date: due, result: "paid" } as const
        const now = { ...entry, toAccountId: savings }
        if (how === "deleted") {
          await app.removeEntry({ id: old.id, version: 1, bill: "reopened" })
          await app.assumeBills()
          await app.settle({ ...pays, entry: { ...now, id: newId(), version: 0 } })
        } else await app.settle({ ...pays, entry: { ...now, bill: "reopened" } })
        expect(await itsOwn()).toMatchObject([{ assumed: false, amount: 500_00 }])
        return left(app)
      }
      const byHand = await ends("deleted")
      expect(await ends("at once")).toEqual(byHand)
      expect(await ends("after the job")).toEqual(byHand)
    },
  )

  it("is as if it was entered anew when it pays another date of the same plan", async () => {
    // What the loan gave today was for November, and a payment that waits was to pay it back.
    const monthly = {
      ...transfer("Every month", "Bike loan", "Savings", 100_00, "2026-11-26"),
      rule: { repeats: "month", every: 1, day: 26 } as const,
    }
    const put = { ...typedToday(loan, bank), amount: 100_00, itemId: monthly.id }
    const ends = async (isDeleted: boolean) => {
      const { app } = await paidOnce(
        { paid: "2026-11-25", isEnded: true },
        {
          items: [monthly, transfer("Payment", "Main bank", "Bike loan", 100_00)],
          transactions: [put],
          settlements: [
            settlementRow(monthly.name, "2026-11-26", { transactionId: put.id }),
            settlementRow("Payment", day, { result: "reopened" }),
          ],
        },
      )
      await app.assumeBills()
      const entry = given({ toAccountId: savings, amount: 100_00, date: today })
      const pays = { itemId: monthly.id, date: "2026-12-26", result: "paid" } as const
      if (isDeleted) {
        await app.removeEntry({ id: put.id, version: 1, bill: "reopened" })
        await app.assumeBills()
        await app.settle({ ...pays, entry })
      } else {
        const changed = { ...entry, id: put.id, version: 1, bill: "reopened" as const }
        await app.settle({ ...pays, entry: changed })
      }
      const closed = (await app.rows("settlements")).filter(({ date }) => date === day)
      expect(closed).toMatchObject([{ result: "skipped" }])
      return left(app)
    }
    expect(await ends(false)).toEqual(await ends(true))
  })

  it("keeps the moment of an entry that goes to a friend as before, and pays no later plan", async () => {
    const monthly = {
      ...transfer("Every month", "Bike loan", "Ravi", 100_00, "2026-12-26"),
      rule: { repeats: "month", every: 1, day: 26 } as const,
    }
    const plan = transfer("Back to Ravi", "Savings", "Ravi", 200_00, "2026-12-28")
    const start = startOf("Main bank", "2027-06-05", [
      monthly,
      { ...plan, since: Date.parse("2026-12-23T06:30:00Z") },
    ])
    const app = await openedOn(open, {
      ...start,
      balanceChecks: (start.balanceChecks ?? []).map((one) =>
        one.accountId === ravi ? { ...one, amount: -500_00 } : one,
      ),
    })
    app.clock.now = Date.parse("2026-12-22T06:30:00Z")
    app.clock.today = "2026-12-22"
    const old = given({ accountId: bank, toAccountId: ravi, amount: 100_00, date: "2026-12-22" })
    await app.saveEntry(old)
    Object.assign(app.clock, { today, now: Date.parse(`${today}T06:30:00Z`) })
    const entry = { ...old, version: 1, accountId: loan }
    await app.settle({ itemId: monthly.id, date: "2026-12-26", result: "paid", entry })
    expect(leftOfPlans(await app.snapshot()).get(plan.id)).toMatchObject({ paid: 0, left: 200_00 })
  })

  it.each(["2026-12-21", "2026-12-23"] as const)(
    "A92: pays what was planned for Meena on %s once it did not go to Ravi, as if it was entered anew",
    async (planned) => {
      const at = (date: DateKey) => Date.parse(`${date}T06:30:00Z`)
      const meena = personRow("Meena")
      const plan = {
        ...transfer("Back to Meena", "Bike loan", "Meena", 200_00, "2026-12-28"),
        since: at(planned),
      }
      const cleared = entryRow("Cleared", {
        ...{ kind: "move", accountId: bank, toAccountId: loan, amount: 1_000_00 },
        ...{ categoryId: null, date: "2026-12-21" },
      })
      const old = entryRow("To Ravi", {
        ...{ kind: "move", accountId: savings, toAccountId: ravi, amount: 200_00 },
        ...{ categoryId: null, date: "2026-12-22", personSince: at("2026-12-22") },
      })
      const ends = async (isDeleted: boolean) => {
        const start = startOf("Main bank", day)
        const app = await openedOn(open, {
          ...{ ...start, transactions: [cleared, old] },
          accounts: [...(start.accounts ?? []), meena],
          balanceChecks: [
            ...(start.balanceChecks ?? []),
            checkRow("Meena", -500_00, { date: "2026-12-20", checkedAt: 1 }),
          ],
          items: [...(start.items?.filter(({ label }) => label === "loan") ?? []), plan],
        })
        await app.assumeBills()
        const entry = given({ toAccountId: meena.id, date: "2026-12-22" })
        if (isDeleted) {
          await app.removeEntry({ id: old.id, version: 1 })
          await app.assumeBills()
          await app.saveEntry(entry)
        } else await app.saveEntry({ ...entry, id: old.id, version: 1 })
        const soon = await left(app)
        await app.assumeBills()
        return { soon, then: await left(app) }
      }
      const changed = await ends(false)
      expect(changed).toEqual(await ends(true))
      expect(changed.then.rows.filter((row) => row.includes('"result":"skipped"'))).toHaveLength(1)
    },
  )

  /*
   * The app took as made what the loan was to give on 23 October. The form of the 24th of December
   * says so, and is stored after midnight, when that date is older than the 62 days of the lists.
   */
  const [longAgo, over] = ["2026-10-23", "2026-12-22"] as const
  const oldDates = (["once", "every quarter", "every month"] as const).flatMap((how) =>
    (["Meena", "Savings"] as const).map((to) => ({ how, to })),
  )
  const oldGift = async ({ how, to }: (typeof oldDates)[number], others: Start["items"] = []) => {
    const at = (date: DateKey) => Date.parse(`${date}T06:30:00Z`)
    const plan = {
      ...transfer("Old plan", "Bike loan", to, 200_00, longAgo),
      ...(how !== "once" && {
        rule: { repeats: "month", every: how === "every month" ? 1 : 3, day: 23 } as const,
      }),
    }
    const paid = (date: DateKey) =>
      entryRow(`Old plan paid ${date}`, {
        ...{ kind: "move", accountId: loan, toAccountId: idOf(to), amount: 200_00 },
        ...{ categoryId: null, date, itemId: plan.id, assumed: true },
        personSince: to === "Meena" ? at(date) : null,
      })
    const later = how === "every month" ? (["2026-11-23", "2026-12-23"] as const) : []
    const wrong = entryRow("To Ravi", {
      ...{ kind: "move", accountId: bank, toAccountId: ravi, amount: 200_00 },
      ...{ categoryId: null, date: longAgo, personSince: at(longAgo) },
    })
    const look = { date: "2026-10-01", checkedAt: 1 } as const
    const start = startOf("Main bank", "2027-06-05")
    const app = await openedOn(open, {
      ...start,
      accounts: [...(start.accounts ?? []), personRow("Meena")],
      balanceChecks: [
        ...(start.balanceChecks ?? []).map((one) =>
          one.accountId === card
            ? one
            : { ...one, ...look, ...(one.accountId === loan && { amount: 0 }) },
        ),
        checkRow("Meena", -700_00, look),
      ],
      items: [
        plan,
        ...(start.items?.filter(({ label }) => label === "loan") ?? []),
        // Both wait. The first pays back what the loan gave, and the second finds nothing.
        transfer(
          "Payment B",
          "Main bank",
          "Bike loan",
          how === "every month" ? 600_00 : 200_00,
          over,
        ),
        transfer("Payment C", "Savings", "Bike loan", 300_00, over),
        ...others,
      ],
      transactions: [paid(longAgo), ...later.map(paid), wrong],
      settlements: [
        settlementRow("Old plan", longAgo),
        ...["Payment B", "Payment C"].map((name) =>
          settlementRow(name, over, { result: "reopened" }),
        ),
        ...later.map((date) => settlementRow("Old plan", date, { pastSettled: true })),
      ],
    })
    const date = { itemId: plan.id, date: longAgo, result: "paid" } as const
    const entry = given({ toAccountId: idOf(to), date: longAgo })
    const inOctober = async () =>
      (await app.rows("transactions")).filter((one) => one.date === longAgo)
    return { app, wrong, date, entry, inOctober }
  }

  it.each(oldDates)(
    "A94: takes the place of what the job took as made to $to, $how, 63 days ago",
    async (about) => {
      const { app, date, entry, wrong, inOctober } = await oldGift(about)
      await app.assumeBills()
      const before = await says(app)
      const saved = await app.settle({ ...date, entry })
      expect(await says(app)).toEqual(before)
      const waits = (await app.rows("settlements")).filter((row) => row.date === over)
      expect(waits).toMatchObject([{ result: "reopened" }, { result: "reopened" }])
      const rows = (await inOctober()).map(({ id, assumed }) => [id, assumed])
      expect(rows).toHaveLength(2)
      expect(rows).toEqual(
        expect.arrayContaining([
          [wrong.id, false],
          [entry.id, false],
        ]),
      )
      await app.assumeBills()
      expect(await says(app)).toEqual(before)
      await app.undo(saved)
      expect(await says(app)).toEqual(before)
    },
  )

  it.each(oldDates)(
    "A94: closes the same after midnight, once the loan gave $to more than that, $how",
    async (about) => {
      const ends = async (on: DateKey) => {
        const { app, date, entry } = await oldGift(about)
        Object.assign(app.clock, { today: on, now: Date.parse(`${on}T06:30:00Z`) })
        await app.assumeBills()
        await app.settle({ ...date, entry: { ...entry, amount: 300_00 } })
        Object.assign(app.clock, { today, now: Date.parse(`${today}T06:30:00Z`) })
        await app.assumeBills()
        const settled = await app.rows("settlements")
        return { ...(await says(app)), settled: settled.map((one) => [one.id, one.result]).sort() }
      }
      expect(await ends(today)).toEqual(await ends(day))
    },
  )

  it.each(oldDates)(
    "A93: counts once what the loan gave $to, $how, 63 days ago, once it did not go to Ravi",
    async (about) => {
      const plan = {
        ...transfer("Back to Meena", "Bike loan", "Meena", 200_00, "2026-12-28"),
        since: Date.parse("2026-11-10T06:30:00Z"),
      }
      const ends = async (isDeleted: boolean) => {
        const { app, date, entry, wrong, inOctober } = await oldGift(about, [plan])
        await app.assumeBills()
        if (isDeleted) {
          await app.removeEntry({ id: wrong.id, version: 1 })
          await app.assumeBills()
          await app.settle({ ...date, entry })
        } else await app.settle({ ...date, entry: { ...entry, id: wrong.id, version: 1 } })
        expect(await inOctober()).toMatchObject([{ accountId: loan, assumed: false }])
        const soon = await left(app)
        await app.assumeBills()
        return { soon, then: await left(app) }
      }
      expect(await ends(false)).toEqual(await ends(true))
    },
  )

  it.each(
    (["a transfer from the loan", "a bill"] as const).flatMap((what) =>
      (["skipped", "reopened"] as const).map((bill) => ({ what, bill })),
    ),
  )(
    "A95: knows a date that was settled long ago, once $what is what the loan gave and is $bill",
    async ({ what, bill }) => {
      // Of each quarter. June was opened again since, and September is not among the lists.
      const isBill = what === "a bill"
      const quarter = itemRow("Each quarter", {
        ...{ amount: 200_00, startsOn: "2026-06-05" },
        rule: { repeats: "month", every: 3, day: 5 },
        ...(isBill
          ? { entryKind: "out", label: "bill", accountId: bank, toAccountId: null }
          : { entryKind: "move", label: "move", accountId: loan, toAccountId: bank }),
        ...{ categoryId: isBill ? categoryOf("House").id : null },
      })
      const plan = transfer("Planned", "Bike loan", "Savings", 200_00, "2026-12-26")
      const paid = (["2026-09-05", "2026-12-05"] as const).map((date) =>
        entryRow(`Each quarter paid ${date}`, {
          ...{ kind: quarter.entryKind, accountId: quarter.accountId, date, itemId: quarter.id },
          ...{ toAccountId: quarter.toAccountId, categoryId: quarter.categoryId, amount: 200_00 },
        }),
      )
      const [, december] = paid
      if (december === undefined) throw new Error("no entry")
      const start = startOf("Main bank", "2027-06-05")
      const over = "2026-12-22"
      const ends = async (isDeleted: boolean) => {
        const app = await openedOn(open, {
          ...start,
          items: [
            ...(start.items?.filter(({ label }) => label === "loan") ?? []),
            ...[quarter, plan],
            transfer("Payment B", "Main bank", "Bike loan", 1_400_00, over),
            transfer("Payment C", "Main bank", "Bike loan", 200_00, over),
          ],
          transactions: paid,
          settlements: [
            settlementRow(quarter.name, "2026-06-05", { result: "reopened" }),
            ...paid.map(({ date }) => settlementRow(quarter.name, date, { pastSettled: true })),
            ...["Payment B", "Payment C"].map((name) =>
              settlementRow(name, over, { result: "reopened" }),
            ),
          ],
        })
        await app.assumeBills()
        const pays = { itemId: plan.id, date: "2026-12-26", result: "paid" } as const
        const entry = given({ toAccountId: savings, date: today })
        if (isDeleted) {
          await app.removeEntry({ id: december.id, version: 1, bill })
          await app.assumeBills()
          await app.settle({ ...pays, entry })
        } else await app.settle({ ...pays, entry: { ...entry, id: december.id, version: 1, bill } })
        const soon = await left(app)
        await app.assumeBills()
        return { soon, then: await left(app) }
      }
      expect(await ends(false)).toEqual(await ends(true))
    },
  )

  it("closes a payment beside such an entry only for what the loan gives more", async () => {
    // Two payments wait. One pays the ₹50 that are owed and the ₹200 that are planned for Ravi today,
    // and the other would pay back the ₹100 that went there before that was said.
    const monthly = {
      ...transfer("Every month", "Bike loan", "Ravi", 100_00, "2026-12-26"),
      rule: { repeats: "month", every: 1, day: 26 } as const,
    }
    const plan = {
      ...transfer("Back to Ravi", "Bike loan", "Ravi", 200_00, today),
      since: Date.parse("2026-12-23T06:30:00Z"),
    }
    const now = Date.parse(`${today}T06:10:00Z`)
    const old = entryRow("To Ravi", {
      ...{ kind: "move", accountId: bank, toAccountId: ravi, amount: 100_00, categoryId: null },
      ...{ date: "2026-12-22", enteredAt: 5, personSince: Date.parse("2026-12-22T06:30:00Z") },
    })
    const { app } = await paidOnce(
      { paid: "2026-11-25", isEnded: true },
      {
        items: [
          ...[monthly, plan],
          ...["First", "Second"].map((name) => transfer(name, "Main bank", "Bike loan", 250_00)),
        ],
        transactions: [old],
        settlements: ["First", "Second"].map((name) =>
          settlementRow(name, day, { result: "reopened" }),
        ),
        balanceChecks: [
          checkRow("What Ravi gave", -500_00, { accountId: ravi, date: today, checkedAt: now }),
          checkRow("What is owed", -50_00, { accountId: loan, date: today, checkedAt: now }),
        ],
      },
    )
    await app.assumeBills()
    const entry = { ...given({ toAccountId: ravi, amount: 100_00, date: today }), id: old.id }
    const about = { itemId: monthly.id, date: "2026-12-26", result: "paid" } as const
    await app.settle({ ...about, entry: { ...entry, version: 1 } })
    const closed = (await app.rows("settlements")).filter(({ result }) => result === "skipped")
    expect(closed).toMatchObject([{ date: day }])
  })

  describe("with an account that is closed", () => {
    const old = accountRow("Old bank", { closedAt: 9, position: 9 })
    const plan = { paid: "2026-11-25", isEnded: true } as const
    const other = accountRow("Old bank", { id: idOf("New bank"), position: 10 })
    const held = (amount: number, others = [old]) =>
      others.map(({ id, name }) =>
        checkRow(id === old.id ? name : "New bank", id === old.id ? amount : 0, {
          ...{ accountId: id, date: today, checkedAt: 1 },
        }),
      )

    it("opens it once such a change leaves something in it, and says so", async () => {
      const put = typedToday(old.id, bank)
      const { app, pays, entry } = await paidOnce(plan, {
        ...{ accounts: [old], balanceChecks: held(500_00), transactions: [put] },
      })
      const before = await storedRows(app)
      const saved = await app.settle({ ...pays, entry: { ...entry, id: put.id } })
      expect(saved).toMatchObject({ reopened: ["Old bank"] })
      expect(await app.account("Old bank")).toMatchObject({ closed: false, balance: 500_00 })
      await app.undo(saved)
      expect(await storedRows(app)).toEqual(before)
    })

    it("stores nothing while its name is taken", async () => {
      const put = typedToday(old.id, bank)
      const accounts = [old, other]
      const { app, pays, entry } = await paidOnce(plan, {
        ...{ accounts, balanceChecks: held(500_00, accounts), transactions: [put] },
      })
      const before = await storedRows(app)
      expect(await refusal(app.settle({ ...pays, entry: { ...entry, id: put.id } }))).toBe(
        "You already have an account with that name. Rename that one first.",
      )
      expect(await storedRows(app)).toEqual(before)
    })

    it.each(["is taken", "is its own"])(
      "leaves it closed when such a change leaves nothing in it, and its name %s",
      async (name) => {
        // It got the ₹500 that were planned from the loan. That they came from the bank was wrong.
        const planned = {
          ...transfer("To the old one", "Bike loan", "Old bank", 500_00),
          status: "ended" as const,
        }
        const put = { ...typedToday(bank, old.id), itemId: planned.id }
        const accounts = name === "is taken" ? [old, other] : [old]
        const { app, entry } = await paidOnce(plan, {
          ...{ accounts, balanceChecks: held(-500_00, accounts), transactions: [put] },
          items: [planned],
          settlements: [settlementRow(planned.name, day, { transactionId: put.id })],
        })
        const saved = await app.saveEntry({ ...entry, id: put.id, toAccountId: old.id })
        expect(saved).toMatchObject({ reopened: [] })
        const rows = await app.rows("accounts")
        expect(rows.find(({ id }) => id === old.id)).toMatchObject({ closedAt: 9 })
      },
    )
  })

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

it("stores the two busy days of a changed entry within the statements of one request", async () => {
  // Fifteen payments are due before what the entry had paid is gone, and fifteen more after that. So
  // many are settled at a time, and the next job takes the others.
  const [, open] = moneyWorlds[0]
  const start = startOf("Main bank", "2026-11-05")
  const many = Array.from({ length: 30 }, (_item, index) =>
    transfer(`Part ${String(index)}`, "Main bank", "Bike loan", 10_00),
  )
  const old = entryRow("Paid", {
    ...{ kind: "move", accountId: bank, toAccountId: loan, amount: 500_00, date: "2026-11-05" },
    ...{ categoryId: null, itemId: idOf("Loan payment") },
  })
  const app = await openedOn(open, {
    ...start,
    items: [...(start.items ?? []), ...many],
    transactions: [old],
    settlements: [
      settlementRow("Loan payment", "2026-11-05", { transactionId: old.id, pastSettled: true }),
    ],
  })
  const batch = vi.spyOn(env.DB, "batch")
  const entry = { ...given({ paysBill: "2026-12-01" }), id: old.id, version: 1 }
  await answer(app, { ...entry, bill: "reopened" })
  const sent = batch.mock.calls.reduce((sum, [statements]) => sum + statements.length, 0)
  batch.mockRestore()
  expect((await app.snapshot()).assumed.length).toBeGreaterThan(24)
  expect(sent).toBeLessThanOrEqual(35)
})
