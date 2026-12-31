import * as fc from "fast-check"
import { expect, it } from "vitest"
import { withPaid } from "../../src/modules/entry/domain/offers"
import { billOn, billsAsked, type Entry } from "../../src/modules/money/domain"
import {
  type Item,
  type MoneySnapshot,
  project,
  safeToSpend,
  withTimePassed,
} from "../../src/modules/timeline/domain"
import { addDays, type DateKey } from "../../src/shared/date"
import { newId } from "../../src/shared/id"
import { runJob } from "../card-bills/play"
import {
  accountRow,
  cardRow,
  checkRow,
  idOf,
  itemRow,
  personRow,
  settlementRow,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { checkFor, expectedOn, rowsFor } from "../helpers/check-balance"
import { type MoneyApp, openMoney } from "../memory/money-app"
import type { Start } from "../memory/world"
import { cases, time } from "../properties/check-rows"

/*
 * A loan that is mostly paid off in the last days, with payments that find nothing to pay, beside
 * transfers out of it that wait for a person. Nothing else happens. So whatever somebody answers
 * about each of them, no day ahead has less than it had just before.
 */

const today: DateKey = "2026-12-25"
const loan = idOf("Bike loan")
const hundreds = (max: number) => fc.integer({ min: 1, max }).map((one) => one * 100_00)
const lately = fc.integer({ min: 0, max: 5 }).map((ago) => addDays(today, -ago))
/** Whether somebody has opened it again, so that it waits for them. */
const waits = fc.constantFrom(false, false, false, true)

const drawn = fc.record({
  owed: hundreds(12),
  /** The first pays all of it more often than not. */
  first: fc.record({ over: fc.constantFrom(0, 0, 0, 200_00, -200_00), due: lately }),
  others: fc.array(
    fc.record({
      from: fc.constantFrom("Main bank", "Main bank", "Savings", "Ravi"),
      ...{ amount: hundreds(8), due: lately, waits },
    }),
    { minLength: 1, maxLength: 3 },
  ),
  gifts: fc.array(
    fc.record({
      to: fc.constantFrom("Everyday card", "Everyday card", "Savings", "Meena", "Main bank"),
      ...{ amount: hundreds(5), due: lately, waits: fc.constantFrom(true, true, false) },
      answer: fc.record({
        onItsDay: fc.boolean(),
        isForBill: fc.boolean(),
        isUndone: fc.constantFrom(false, false, true),
        isSeen: fc.boolean(),
      }),
    }),
    { minLength: 1, maxLength: 2 },
  ),
  payer: fc.constantFrom("Main bank", "Savings"),
  /** Within the days ahead, or long after them. */
  next: fc.constantFrom<DateKey>("2026-12-26", "2027-01-05", "2027-06-05"),
  /** It costs interest, which is added on the day of its payment. That has begun in these days then. */
  costs: fc.option(fc.record({ rateBps: fc.constantFrom(1_200, 3_600), startsOn: lately })),
  hasJobRun: fc.constantFrom(true, true, false),
})
type Drawn = typeof drawn extends fc.Arbitrary<infer T> ? T : never

function startOf({ owed, first, others, gifts, payer, next, costs }: Drawn): Start {
  const look = { date: "2026-12-20", checkedAt: 1 } as const
  // Before the bill was due, or what was taken for it would not come back to them.
  const old = { date: "2026-12-10", checkedAt: 1 } as const
  const once = (name: string, from: string, to: string, amount: number, startsOn: DateKey) =>
    itemRow(name, {
      ...{ entryKind: "move", label: "move", accountId: idOf(from), toAccountId: idOf(to) },
      ...{ amount, startsOn, rule: { repeats: "once" } },
    })
  const nameOf = (what: string, index: number) => `${what} ${String(index)}`
  // Money into the bank is on no day ahead before it is there, and so is what it costs.
  const isExpected = gifts.every(({ to }) => to !== "Main bank")
  const isBack = ({ to }: { to: string }, index: number) =>
    to === "Meena" && gifts.findIndex((one) => one.to === "Meena") === index
  const opened = [
    ...others.map((one, index) => ({ ...one, name: nameOf("Payment", index) })),
    ...gifts
      .map((one, index) => ({ ...one, name: nameOf("Gift", index), isBack: isBack(one, index) }))
      .filter((one) => !one.isBack),
  ].filter((one) => one.waits)
  return {
    accountTypes: startTypes,
    accounts: [
      accountRow("Main bank"),
      accountRow("Savings", { position: 1, typeId: typeOf("Savings").id }),
      accountRow("Bike loan", { position: 2, typeId: typeOf("Loan").id }),
      cardRow("Everyday card", {
        ...{ position: 3, statementDay: 1, dueDay: 18, paidFromId: idOf(payer) },
      }),
      personRow("Ravi"),
      personRow("Meena"),
    ],
    balanceChecks: [
      checkRow("Main bank", 20_000_00, old),
      checkRow("Savings", 20_000_00, old),
      checkRow("Bike loan", -owed, look),
      checkRow("Everyday card", -200_00, { date: "2026-11-15", checkedAt: 1 }),
      checkRow("Ravi", 5_000_00, look),
      checkRow("Meena", 0 - (gifts.find(({ to }) => to === "Meena")?.amount ?? 0), look),
    ],
    items: [
      once("All of it", "Main bank", "Bike loan", Math.max(100_00, owed + first.over), first.due),
      ...others.map(({ from, amount, due }, index) =>
        once(nameOf("Payment", index), from, "Bike loan", amount, due),
      ),
      ...gifts.map(({ to, amount, due }, index) =>
        // What pays Meena back is told by what is open with her, not by its date.
        isBack({ to }, index)
          ? { ...once(nameOf("Gift", index), "Bike loan", to, amount, due), since: 1 }
          : once(nameOf("Gift", index), "Bike loan", to === "Meena" ? "Savings" : to, amount, due),
      ),
      itemRow("Loan payment", {
        ...{
          entryKind: "move",
          label: "loan",
          rateBps: 0,
          startsOn: next,
          ...(isExpected && costs),
        },
        ...{ accountId: idOf("Main bank"), toAccountId: loan, amount: 500_00 },
      }),
    ],
    settlements: opened.map(({ name, due }) => settlementRow(name, due, { result: "reopened" })),
  }
}

/** Safe to spend for some paydays, and what the accounts that count hold on each day ahead. */
const said = (snapshot: MoneySnapshot) => [
  ...(["2026-12-26", "2026-12-28", "2027-01-20"] as const).map(
    (payday) => safeToSpend({ ...snapshot, mainIncome: { payday, late: null } }).raw,
  ),
  ...project(snapshot, 45).map(({ balance }) => balance),
]

/** Says that a transfer was made, as the Add screen does, which shows what will be stored. */
async function give(
  app: MoneyApp,
  { id: itemId, amount, toAccountId }: Item,
  { due, onItsDay, isForBill }: { due: DateKey; onItsDay: boolean; isForBill: boolean },
) {
  const payment = {
    ...{ id: newId(), kind: "move" as const, accountId: loan, toAccountId, amount, note: "" },
    ...{ date: onItsDay ? due : today, categoryId: null },
    ...{ beforeCheck: false, toBeforeCheck: false },
  }
  const entry: Entry = {
    ...payment,
    ...{ enteredAt: app.clock.now, itemId: null, goalId: null },
    ...{ assumed: false, nextBill: false, notForBill: false },
  }
  const snapshot = await app.snapshot()
  const facts = snapshot.cards.find(({ accountId }) => accountId === toAccountId)
  const own = facts && billOn(facts.bills, payment.date)?.statementDate
  const isAsked = facts !== undefined && billsAsked(facts, entry, today).length > 0
  const paysBill = isAsked && isForBill && own !== undefined ? own : null
  const input = { ...payment, version: 0, ...(isAsked && { paysBill }) }
  const isBack = toAccountId === idOf("Meena")
  const state = snapshot.items.find(({ item }) => item.id === itemId)
  if (state === undefined) throw new Error("not planned")
  const taken = state.settlements.find(({ date }) => date === due)?.transactionId
  const match = {
    ...{ id: itemId, item: state.item, due, amount, asks: true, isOn: true, isAlike: true },
    replaces: snapshot.assumed.filter(({ id }) => id === taken),
  }
  const shown = withPaid(snapshot, {
    ...{ entry, before: null, match: isBack ? null : match, paysBill: input.paysBill },
  })
  const saved = isBack
    ? await app.saveEntry({ ...input, fills: itemId })
    : await app.settle({ itemId, date: due, result: "paid", entry: input })
  expect(said(await app.snapshot()), "as Add shows it").toEqual(said(shown))
  return saved
}

/**
 * The same with a balance check of Savings. After one of the bank, what was paid from it before that
 * would not come back. Null where the check asks nothing.
 */
async function seen(app: MoneyApp, { name, amount, toAccountId }: Item) {
  const snapshot = await app.snapshot()
  if (toAccountId !== idOf("Savings")) return null
  const about = { accountId: toAccountId, amount: expectedOn(snapshot, toAccountId) + amount }
  const rows = rowsFor(snapshot, about.accountId, about.amount)
  if (!rows.some((row) => row.name === name && !row.happened)) return null
  const answers = Object.fromEntries(rows.map((row) => [row.name, row.happened]))
  return app.checkBalance(checkFor(snapshot, about, { answers: { ...answers, [name]: true } }))
}

it("leaves no day with less once somebody says that a loan gave something", time, async () => {
  await fc.assert(
    fc.property(drawn, async (draw) => {
      const app = await openMoney(startOf(draw))
      app.clock.today = today
      app.clock.now = Date.parse(`${today}T06:30:00Z`)
      if (draw.hasJobRun) await runJob(app)
      for (const [index, { due, answer }] of draw.gifts.entries()) {
        app.clock.now += 60_000
        // The job settles what time has, and opens what has to be asked, with or without an answer.
        const byNow = (facts: MoneySnapshot) => withTimePassed(facts, app.clock.now)
        const stored = await app.snapshot()
        const facts = byNow(stored)
        const state = facts.items.find(({ item }) => item.name === `Gift ${String(index)}`)
        if (state === undefined) throw new Error("not planned")
        const before = said(facts)
        // What was taken as made on its day is a correction when it names another one.
        const isTaken = state.settlements.some(({ result }) => result === "paid")
        const onItsDay = isTaken || answer.onItsDay
        const isNoLess = (what: string, now: MoneySnapshot, than = before) => {
          const least = Math.min(...said(now).map((one, day) => one - (than[day] ?? 0)))
          expect(least, what).toBeGreaterThanOrEqual(0)
          // No payment took more than was owed.
          const held = now.accounts.find(({ account }) => account.id === loan)?.balance
          expect(held, what).toBeLessThanOrEqual(0)
        }
        const day = { due, onItsDay, isForBill: answer.isForBill }
        const checked = answer.isSeen ? await seen(app, state.item) : null
        const saved = checked ?? (await give(app, state.item, day))
        // What time has settled by itself leaves the rest to the job, which has not run then.
        isNoLess("at once", await app.snapshot(), isTaken ? said(stored) : before)
        if (answer.isUndone) {
          await app.undo(saved)
          isNoLess("after Undo", byNow(await app.snapshot()))
        } else {
          await runJob(app)
          isNoLess("after the job", await app.snapshot())
        }
      }
    }),
    { numRuns: Math.ceil(cases / 10) },
  )
})
