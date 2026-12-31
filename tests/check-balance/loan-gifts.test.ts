import * as fc from "fast-check"
import { expect, it } from "vitest"
import { withPaid } from "../../src/modules/entry/domain/offers"
import { billOn, billsAsked, type Entry } from "../../src/modules/money/domain"
import {
  filledIn,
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
const [loan, other] = [idOf("Bike loan"), idOf("Car loan")]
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
      to: fc.constantFrom(
        ...["Everyday card", "Everyday card", "Savings", "Meena", "Main bank"],
        ...["Car loan", "Car loan"],
      ),
      ...{ amount: hundreds(5), due: lately, waits: fc.constantFrom(true, true, false) },
      answer: fc.record({
        onItsDay: fc.boolean(),
        isForBill: fc.boolean(),
        /** To the other loan: an amount that somebody typed, up to all that is owed on it. */
        isTyped: fc.boolean(),
        isUndone: fc.constantFrom(false, false, true),
        isSeen: fc.boolean(),
      }),
    }),
    { minLength: 1, maxLength: 2 },
  ),
  /** What the bank paid to the other loan, and what is owed on that. */
  other: fc.record({ owed: hundreds(12), paid: hundreds(8), due: lately }),
  payer: fc.constantFrom("Main bank", "Savings"),
  /** Within the days ahead, or long after them. */
  next: fc.constantFrom<DateKey>("2026-12-26", "2027-01-05", "2027-06-05"),
  /** It costs interest, which is added on the day of its payment. That has begun in these days then. */
  costs: fc.option(fc.record({ rateBps: fc.constantFrom(1_200, 3_600), startsOn: lately })),
  hasJobRun: fc.constantFrom(true, true, false),
})
type Drawn = typeof drawn extends fc.Arbitrary<infer T> ? T : never

function startOf({ owed, first, others, gifts, other, payer, next, costs }: Drawn): Start {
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
      accountRow("Car loan", { position: 6, typeId: typeOf("Loan").id }),
    ],
    balanceChecks: [
      checkRow("Main bank", 20_000_00, old),
      checkRow("Savings", 20_000_00, old),
      checkRow("Bike loan", -owed, look),
      checkRow("Everyday card", -200_00, { date: "2026-11-15", checkedAt: 1 }),
      checkRow("Ravi", 5_000_00, look),
      checkRow("Car loan", -other.owed, look),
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
      once("To the other", "Main bank", "Car loan", other.paid, other.due),
      itemRow("Car payment", {
        ...{ entryKind: "move", label: "loan", rateBps: 0, startsOn: "2027-06-15" },
        ...{ accountId: idOf("Main bank"), toAccountId: idOf("Car loan"), amount: 500_00 },
      }),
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

/**
 * Says that a transfer was made, as the Add screen does, which shows what will be stored. Null where
 * the other loan has nothing left to take.
 */
async function give(
  app: MoneyApp,
  { id: itemId, amount: planned, toAccountId }: Item,
  {
    due,
    onItsDay,
    isForBill,
    isTyped,
  }: { due: DateKey } & Record<"onItsDay" | "isForBill" | "isTyped", boolean>,
) {
  const snapshot = await app.snapshot()
  const state = snapshot.items.find(({ item }) => item.id === itemId)
  if (state === undefined) throw new Error("not planned")
  const taken = state.settlements.find(({ date }) => date === due)?.transactionId
  const replaces = snapshot.assumed.filter(({ id }) => id === taken)
  const about = {
    ...{ id: newId(), kind: "move" as const, accountId: loan, toAccountId, note: "" },
    ...{ date: onItsDay ? due : today, categoryId: null },
    ...{ beforeCheck: false, toBeforeCheck: false },
  }
  const now = {
    ...{ enteredAt: app.clock.now, itemId: null, goalId: null },
    ...{ assumed: false, nextBill: false, notForBill: false },
  }
  const isFilled = toAccountId === other && !isTyped
  const known = { fills: itemId, due, instead: replaces[0] }
  const held = snapshot.accounts.find(({ account }) => account.id === other)?.balance ?? 0
  const owed = replaces.reduce((sum, one) => sum + one.amount, 0 - held)
  const most = toAccountId === other ? Math.min(planned, owed) : planned
  const amount = isFilled ? filledIn(snapshot, { ...about, ...now, amount: planned }, known) : most
  if (amount === null || amount === 0) return null
  const payment = { ...about, amount }
  const entry: Entry = { ...payment, ...now }
  const facts = snapshot.cards.find(({ accountId }) => accountId === toAccountId)
  const own = facts && billOn(facts.bills, payment.date)?.statementDate
  const isAsked = facts !== undefined && billsAsked(facts, entry, today).length > 0
  const paysBill = isAsked && isForBill && own !== undefined ? own : null
  const input = {
    ...{ ...payment, version: 0 },
    ...(isAsked && { paysBill }),
    ...(isFilled && { fills: itemId }),
  }
  const isBack = toAccountId === idOf("Meena")
  const match = {
    ...{ id: itemId, item: state.item, due, amount, asks: true, isOn: true, isAlike: true },
    replaces,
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
          // What somebody types can be more than the horizon counted on.
          const isOther = state.item.toAccountId === other && answer.isTyped
          const least = Math.min(...said(now).map((one, day) => one - (than[day] ?? 0)))
          if (!isOther) expect(least, what).toBeGreaterThanOrEqual(0)
          // No payment took more than was owed.
          for (const { account, balance } of now.accounts) {
            if ([loan, other].includes(account.id))
              expect(balance, `${what}, ${account.name}`).toBeLessThanOrEqual(0)
          }
        }
        const day = { due, onItsDay, isForBill: answer.isForBill, isTyped: answer.isTyped }
        const checked = answer.isSeen ? await seen(app, state.item) : null
        const saved = checked ?? (await give(app, state.item, day))
        if (saved === null) continue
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
