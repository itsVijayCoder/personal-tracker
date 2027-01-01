import * as fc from "fast-check"
import { expect, it } from "vitest"
import type { MoneyRows, StoredLists } from "../../src/modules/money/application/ports"
import { storedAfter } from "../../src/modules/money/application/after"
import { factsOf } from "../../src/modules/money/application/facts"
import { withPaid } from "../../src/modules/entry/domain/offers"
import {
  billOn,
  billsAsked,
  cardBills,
  type Entry,
  type EntryInput,
  isBetweenLoans,
} from "../../src/modules/money/domain"
import {
  cappedBy,
  debtOf,
  type Item,
  type MoneySnapshot,
  openOccurrences,
  project,
  safeToSpend,
  withTimePassed,
} from "../../src/modules/timeline/domain"
import { leftOfPlans } from "../../src/modules/timeline/domain/paying-back"
import { type Change, stampAll } from "../../src/shared/commit"
import { addDays, type DateKey } from "../../src/shared/date"
import { AppError } from "../../src/shared/errors"
import { newId } from "../../src/shared/id"
import { runJob } from "../card-bills/play"
import {
  accountRow,
  cardRow,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  personRow,
  settlementRow,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { checkFor, expectedOn, rowsFor } from "../helpers/check-balance"
import { everyPageOpens } from "../helpers/every-page"
import { storedRows } from "../helpers/stored-rows"
import { type MoneyApp, openMoney } from "../memory/money-app"
import type { Start } from "../memory/world"
import { cases, time } from "../properties/check-rows"

/*
 * A loan that is mostly paid off in the last days, with payments that find nothing to pay, beside
 * transfers out of it that wait for a person. Nothing else happens. So whatever somebody answers
 * about each of them, no day ahead has less than it had just before. From one loan to the other money
 * moves only on the day on which somebody records it.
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
      /** The other loan can give too. */
      from: fc.constantFrom("Bike loan", "Bike loan", "Bike loan", "Car loan"),
      to: fc.constantFrom(
        ...["Everyday card", "Everyday card", "Savings", "Meena", "Main bank"],
        ...["the other loan", "the other loan"],
      ),
      ...{ amount: hundreds(5), due: lately, waits: fc.constantFrom(true, true, false) },
      answer: fc.record({
        onItsDay: fc.boolean(),
        isForBill: fc.boolean(),
        /** What pays Meena back is said to be her regular transfer, which waits and is from Savings. */
        isRegular: fc.boolean(),
        isUndone: fc.constantFrom(false, false, true),
        isSeen: fc.boolean(),
      }),
    }),
    { minLength: 1, maxLength: 2 },
  ),
  /** What the loan is to give on one of the days ahead. */
  later: fc.option(
    fc.record({ amount: hundreds(5), on: fc.constantFrom<DateKey>("2026-12-28", "2027-01-10") }),
  ),
  /** What the bank paid to the other loan, and what is owed on that. */
  other: fc.record({ owed: hundreds(12), paid: hundreds(8), due: lately }),
  payer: fc.constantFrom("Main bank", "Savings"),
  /** Within the days ahead, or long after them. */
  next: fc.constantFrom<DateKey>("2026-12-26", "2027-01-05", "2027-06-05"),
  /**
   * It costs interest, which is added on the day of its payment. That has begun in these days then,
   * and may be opened again, or it would pay the loan off by itself.
   */
  costs: fc.option(
    fc.record({ rateBps: fc.constantFrom(1_200, 3_600), startsOn: lately, waits: fc.boolean() }),
  ),
  hasJobRun: fc.constantFrom(true, true, false),
})
type Drawn = typeof drawn extends fc.Arbitrary<infer T> ? T : never

const loans = [loan, other].map((id) => ({ id, behaviour: "loan" as const }))
const targetOf = ({ from, to }: { from: string; to: string }) =>
  to === "the other loan" ? (from === "Car loan" ? "Bike loan" : "Car loan") : to
const isRecorded = ({ from, to }: { from: string; to: string }) =>
  isBetweenLoans({ accountId: idOf(from), toAccountId: idOf(targetOf({ from, to })) }, loans)

const regularName = "Regular"

function startOf(
  { owed, first, others, gifts, later, other, payer, next, costs }: Drawn,
  isRegularTaken = false,
): Start {
  const look = { date: "2026-12-20", checkedAt: 1 } as const
  // Before the bill was due, or what was taken for it would not come back to them.
  const old = { date: "2026-12-10", checkedAt: 1 } as const
  const once = (name: string, from: string, to: string, amount: number, startsOn: DateKey) =>
    itemRow(name, {
      ...{ entryKind: "move", label: "move", accountId: idOf(from), toAccountId: idOf(to) },
      ...{ amount, startsOn, rule: { repeats: "once" } },
    })
  const nameOf = (what: string, index: number) => `${what} ${String(index)}`
  const isBack = ({ to }: { to: string }, index: number) =>
    to === "Meena" && gifts.findIndex((one) => one.to === "Meena") === index
  const opened = [
    ...others.map((one, index) => ({ ...one, name: nameOf("Payment", index) })),
    ...gifts
      .map((one, index) => ({ ...one, name: nameOf("Gift", index), isBack: isBack(one, index) }))
      .filter((one) => !one.isBack && !isRecorded(one)),
  ].filter((one) => one.waits)
  const regular = gifts
    .filter(isBack)
    .map(({ amount, due }) => ({ name: regularName, amount, due }))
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
      ...gifts.flatMap(({ from, to, amount, due }, index) => {
        const name = nameOf("Gift", index)
        // What pays Meena back is told by what is open with her, not by its date.
        if (isBack({ to }, index))
          return [{ ...once(name, "Bike loan", to, amount, due), since: 1 }]
        const planned = once(
          name,
          from,
          to === "Meena" ? "Savings" : targetOf({ from, to }),
          amount,
          due,
        )
        return isBetweenLoans(planned, loans) ? [] : [planned]
      }),
      ...regular.map(({ name, amount, due }) => once(name, "Savings", "Meena", amount, due)),
      ...(later ? [once("Later", "Bike loan", "Savings", later.amount, later.on)] : []),
      once("To the other", "Main bank", "Car loan", other.paid, other.due),
      itemRow("Car payment", {
        ...{ entryKind: "move", label: "loan", rateBps: 0, startsOn: "2027-06-15" },
        ...{ accountId: idOf("Main bank"), toAccountId: idOf("Car loan"), amount: 500_00 },
      }),
      itemRow("Loan payment", {
        ...{
          entryKind: "move",
          label: "loan",
          ...{ startsOn: costs?.startsOn ?? next, rateBps: costs?.rateBps ?? 0 },
        },
        ...{ accountId: idOf("Main bank"), toAccountId: loan, amount: 500_00 },
      }),
    ],
    settlements: [
      ...opened,
      ...(isRegularTaken ? [] : regular),
      ...(costs?.waits ? [{ name: "Loan payment", due: costs.startsOn }] : []),
    ].map(({ name, due }) => settlementRow(name, due, { result: "reopened" })),
  }
}

/** Safe to spend for some paydays, and what the accounts that count hold on each day ahead. */
const said = (snapshot: MoneySnapshot) => [
  ...(["2026-12-26", "2026-12-28", "2027-01-20"] as const).map(
    (payday) => safeToSpend({ ...snapshot, mainIncome: { payday, late: null } }).raw,
  ),
  ...project(snapshot, 45).map(({ balance }) => balance),
]

/** What the Add screen sends of a transfer, and what is stored besides. */
const typedOn = (app: MoneyApp, date: DateKey) => ({
  input: {
    ...{ id: newId(), version: 0, kind: "move" as const, note: "", date, categoryId: null },
    ...{ beforeCheck: false, toBeforeCheck: false },
  },
  now: {
    ...{ enteredAt: app.clock.now, itemId: null, goalId: null },
    ...{ assumed: false, nextBill: false, notForBill: false },
  },
})

/** What the rules read of the lists. What an account paid today is not among it. */
const factsIn = (lists: StoredLists, on: DateKey) => {
  const facts = factsOf(lists, on)
  const states = facts.items.map((state) => [
    state.item.id,
    openOccurrences(state, on, addDays(on, 60)).map(({ due }) => due),
  ])
  return {
    ...{ said: said({ ...facts, everydayToday: {} }), dates: states.sort() },
    balances: facts.accounts.map(({ account, balance }) => [account.id, balance]),
    bills: facts.cards.map((card) => cardBills(card, on)),
    left: [...leftOfPlans(facts)].sort(),
    assumed: facts.assumed.map(({ id }) => id).sort(),
  }
}

/**
 * Each save works with lists that it changes in memory, step after step. So after each one these have
 * to say the same as when all is read anew.
 */
function watched(app: MoneyApp): MoneyApp {
  const { commit, money } = app
  const store = commit.commit.bind(commit)
  commit.commit = async (changes, about, context) => {
    const before = await money.lists(context.today)
    const done = await store(changes, about, context)
    const all = stampAll([...changes, ...(about.following ?? [])], context) as Change<MoneyRows>[]
    const carried = factsIn(storedAfter(before, all, context.today), context.today)
    expect(carried, "as it is read anew").toEqual(
      factsIn(await money.lists(context.today), context.today),
    )
    return done
  }
  return app
}

/** Says that a planned transfer was made, as the Add screen does, which shows what will be stored. */
async function give(
  app: MoneyApp,
  { id: itemId, amount, accountId, toAccountId }: Item,
  {
    due,
    onItsDay,
    isForBill,
    isRegular,
  }: { due: DateKey } & Record<"onItsDay" | "isForBill" | "isRegular", boolean>,
) {
  const snapshot = await app.snapshot()
  const isToMeena = toAccountId === idOf("Meena")
  const answers = isToMeena && isRegular ? idOf(regularName) : itemId
  const state = snapshot.items.find(({ item }) => item.id === answers)
  if (state === undefined) throw new Error("not planned")
  const taken = state.settlements.find(({ date }) => date === due)?.transactionId
  const { input: typed, now } = typedOn(app, onItsDay ? due : today)
  const payment = { ...typed, accountId, toAccountId, amount }
  const entry: Entry = { ...payment, ...now }
  const facts = snapshot.cards.find(({ accountId }) => accountId === toAccountId)
  const own = facts && billOn(facts.bills, payment.date)?.statementDate
  const isAsked = facts !== undefined && billsAsked(facts, entry, today).length > 0
  const paysBill = isAsked && isForBill && own !== undefined ? own : null
  const input = { ...payment, ...(isAsked && { paysBill }) }
  const isBack = isToMeena && !isRegular
  const match = {
    ...{ id: answers, item: state.item, due, amount, asks: true, isOn: true, isAlike: true },
    replaces: snapshot.assumed.filter(({ id }) => id === taken),
  }
  const shown = withPaid(snapshot, {
    ...{ entry, before: null, match: isBack ? null : match, paysBill: input.paysBill },
  })
  const saved = isBack
    ? await app.saveEntry({ ...input, fills: itemId })
    : await app.settle({ itemId: answers, date: due, result: "paid", entry: input })
  expect(said(await app.snapshot()), "as Add shows it").toEqual(said(shown))
  return saved
}

/** Records what went from one loan to the other. Null where that one has nothing left to take. */
async function record(app: MoneyApp, { from, amount: most, due, answer }: Drawn["gifts"][number]) {
  const snapshot = await app.snapshot()
  const [accountId, toAccountId] = from === "Car loan" ? [other, loan] : [loan, other]
  const { input, now } = typedOn(app, answer.onItsDay ? due : today)
  const sides = { accountId, toAccountId }
  const { amount } = cappedBy(snapshot, { ...input, ...now, ...sides, amount: most })
  if (amount === 0) return null
  const shown = withPaid(snapshot, {
    ...{
      entry: { ...input, ...now, ...sides, amount },
      before: null,
      match: null,
      paysBill: undefined,
    },
  })
  // It is none of the payments that are planned for that loan, which the app asks about.
  const notFor = snapshot.items.map(({ item }) => item.id)
  const saved = await app.saveEntry({ ...input, ...sides, amount, notFor })
  expect(said(await app.snapshot()), "as Add shows it").toEqual(said(shown))
  return saved
}

/**
 * Says something more about the last entry that somebody made, and nothing else. What a card or a date
 * was paid with is asked anew then, so it is left out here.
 */
async function note(app: MoneyApp) {
  const rows = (await app.rows("transactions")).filter(({ assumed }) => !assumed)
  const last = rows.toSorted((one, two) => two.enteredAt - one.enteredAt)[0]
  if (last === undefined || last.itemId !== null) return
  const { id, version, kind, accountId, toAccountId, amount, date, categoryId } = last
  const { beforeCheck, toBeforeCheck } = last
  const known = { id, version, kind, accountId, toAccountId, amount, date, categoryId }
  const settled = async () => (await app.snapshot()).items.map(({ settlements }) => settlements)
  const [before, dates] = [said(await app.snapshot()), await settled()]
  await app.saveEntry({ ...known, beforeCheck, toBeforeCheck, note: "For the tickets" })
  expect(said(await app.snapshot()), "with a note").toEqual(before)
  expect(await settled(), "with a note").toEqual(dates)
}

/** No payment took more than was owed, and Plan says what is. */
const isInNoCredit = (now: MoneySnapshot, what: string) => {
  const owed = now.accounts
    .filter(({ account }) => [loan, other].includes(account.id))
    .map(({ balance }) => 0 - balance)
  expect(Math.min(...owed), what).toBeGreaterThanOrEqual(0)
  expect(debtOf(now).left, what).toBe(owed.reduce((sum, one) => sum + one, 0))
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
      await everyPageOpens(app)
      for (const [index, gift] of draw.gifts.entries()) {
        const { due, answer } = gift
        app.clock.now += 60_000
        // The job settles what time has, and opens what has to be asked, with or without an answer.
        const byNow = (facts: MoneySnapshot) => withTimePassed(facts, app.clock.now)
        const facts = byNow(await app.snapshot())
        const before = said(facts)
        const isNoLess = async (what: string) => {
          const now = await app.snapshot()
          const least = Math.min(...said(byNow(now)).map((one, day) => one - (before[day] ?? 0)))
          // What nobody planned is new, and lowers what comes after it.
          if (!isRecorded(gift)) expect(least, what).toBeGreaterThanOrEqual(0)
          isInNoCredit(now, what)
          await everyPageOpens(app)
        }
        const answered = async () => {
          if (isRecorded(gift)) return record(app, gift)
          const state = facts.items.find(({ item }) => item.name === `Gift ${String(index)}`)
          if (state === undefined) throw new Error("not planned")
          // What was taken as made on its day is a correction when it names another one.
          const isTaken = state.settlements.some(({ result }) => result === "paid")
          const day = { ...answer, due, onItsDay: isTaken || answer.onItsDay }
          const checked = answer.isSeen ? await seen(app, state.item) : null
          return checked ?? give(app, state.item, day)
        }
        const saved = await answered()
        if (saved === null) continue
        await isNoLess("at once")
        if (answer.isUndone) {
          await app.undo(saved)
          await isNoLess("after Undo")
        } else {
          await runJob(app)
          await isNoLess("after the job")
          await note(app)
        }
      }
    }),
    { numRuns: Math.ceil(cases / 10) },
  )
})

/** An entry that somebody corrects later into what the loan gave, on any day and either side of it. */
const wrong = fc.record({
  way: fc.constantFrom(
    ...([
      ["Bike loan", "Savings"],
      ["Bike loan", "Main bank"],
      ["Bike loan", "Ravi"],
      ["Savings", "Bike loan"],
      ["Main bank", "Bike loan"],
      ["Main bank", "Savings"],
      ["Savings", "Ravi"],
    ] as const),
  ),
  /** What is planned for Meena was said after somebody had entered it. */
  isPlanLater: fc.boolean(),
  ...{ amount: hundreds(6), beforeCheck: fc.boolean(), onItsDay: fc.boolean() },
  /** Whether each save is compared with what is read after it, which takes a while. */
  isWatched: fc.constantFrom(true, false, false, false),
  /** Whether it was said to be the first planned payment of the loan, which is then not made. */
  isPayment: fc.boolean(),
  /** Or the payment that the loan has each month, when one of its days is over. */
  isMonthly: fc.boolean(),
  /** What was planned for one of the next days has gone already. */
  isEarly: fc.constantFrom(false, false, true),
  /** What somebody says of that one then. */
  bill: fc.constantFrom("reopened" as const, "skipped" as const),
  /** The app took it as made. Without that answer nothing is left to pay her, so a gift is new. */
  isRegularTaken: fc.boolean(),
  /** Or a date of so long ago that the facts leave it out, of a plan with the sides of the entry. */
  old: fc.option(
    fc.record({
      plan: fc.constantFrom(...(["goes on", "is over", "has ended", "was ended by hand"] as const)),
      ...{ amount: hundreds(10), onItsDay: fc.boolean() },
      due: fc.constantFrom<DateKey>("2026-10-05", "2026-11-05", "2026-11-25"),
      /** The first of its dates was opened again since. Those after it are settled and left out. */
      isFirstOpen: fc.boolean(),
      /** Of the last day of one that has ended nobody said anything, so it is open once that goes on. */
      isLastOpen: fc.boolean(),
      /** The plan was for the loan to give it to Savings. That it did not come from there was wrong. */
      isKept: fc.constantFrom(false, false, true),
    }),
  ),
  date: fc.integer({ min: 0, max: 8 }).map((ago) => addDays(today, -ago)),
})
type Wrong = typeof wrong extends fc.Arbitrary<infer T> ? T : never

type Old = NonNullable<Wrong["old"]>

/** A plan of which an entry paid a date of October or November, with that entry. */
function planOfOld({
  old,
  way: [from, to],
  amount,
  date,
}: Pick<Wrong, "amount" | "date"> & { old: Old; way: readonly [string, string] }) {
  const isPayment = old.plan === "has ended"
  // Nothing pays a date of one that has ended.
  const isKept = old.isKept && !old.plan.includes("ended")
  const [payer, target] = isPayment
    ? ["Main bank", "Bike loan"]
    : isKept
      ? ["Bike loan", "Savings"]
      : [from, to]
  const last = old.due === "2026-11-25" ? today : "2026-12-05"
  const isFirstOpen = old.isFirstOpen && old.plan !== "is over" && old.due.endsWith("-05")
  const item = itemRow("Old", {
    ...{ entryKind: "move", accountId: idOf(payer), toAccountId: idOf(target), amount: old.amount },
    ...{ label: isPayment ? "loan" : "move", rateBps: isPayment ? 0 : null },
    startsOn: isFirstOpen ? "2026-07-05" : old.due,
    ...(old.plan === "is over" && { rule: { repeats: "once" } }),
    ...(old.plan.includes("ended") && { status: "ended", endsOn: last }),
  })
  const enteredAt = Date.parse(`${today}T06:00:00Z`)
  const entry = entryRow("Old one", {
    ...{ kind: "move", accountId: isKept ? idOf("Main bank") : item.accountId, amount },
    ...{ toAccountId: item.toAccountId, date: old.onItsDay ? old.due : date, itemId: item.id },
    // After the last look at the loan, as the one that is entered anew.
    enteredAt,
    personSince: item.toAccountId === idOf("Ravi") ? enteredAt : null,
  })
  const isLastOpen = old.isLastOpen && old.plan.includes("ended")
  const later = [
    ...(old.due === "2026-10-05" ? (["2026-11-05"] as const) : []),
    ...(isLastOpen ? [] : ([last] as const)),
  ].filter(() => old.plan !== "is over")
  const before = (["2026-08-05", "2026-09-05", "2026-10-05"] as const).filter(
    (due) => due < old.due,
  )
  const settlements = [
    ...(isFirstOpen
      ? [
          settlementRow("Old", "2026-07-05", { result: "reopened", pastSettled: true }),
          ...before.map((due) =>
            settlementRow("Old", due, { result: "skipped", pastSettled: true }),
          ),
        ]
      : []),
    settlementRow("Old", old.due, { transactionId: entry.id, pastSettled: true }),
    ...later.map((due) => settlementRow("Old", due, { result: "skipped", pastSettled: true })),
  ]
  return { item, entry, settlements, isKept }
}

/**
 * Households that are drawn too seldom: in most it matters what becomes of a date of long ago that an
 * entry had paid.
 */
function rareHouseholds(): [Drawn, Wrong][] {
  const answer = {
    ...{ onItsDay: false, isForBill: false, isRegular: false, isUndone: false, isSeen: false },
  }
  const waiting = (due: DateKey): Drawn["gifts"][number] => ({
    ...{ from: "Bike loan", to: "Everyday card", amount: 100_00, due, waits: true, answer },
  })
  const one: Drawn = {
    ...{ owed: 100_00, first: { over: 0, due: today }, payer: "Main bank", next: "2026-12-26" },
    others: [{ from: "Main bank", amount: 100_00, due: today, waits: false }],
    ...{ gifts: [waiting(today)], later: null, costs: null, hasJobRun: true },
    other: { owed: 100_00, paid: 100_00, due: today },
  }
  const entry: Wrong = {
    ...{ way: ["Savings", "Bike loan"], amount: 100_00, beforeCheck: false, onItsDay: false },
    ...{ isPayment: false, isMonthly: false, isEarly: false, bill: "reopened", date: today },
    ...{ isRegularTaken: false, isPlanLater: false, isWatched: true, old: null },
  }
  const old: Omit<Old, "plan"> = {
    ...{ amount: 100_00, onItsDay: false, isKept: false, isLastOpen: false, isFirstOpen: false },
    due: "2026-10-05",
  }
  const given: Drawn["gifts"][number] = {
    ...{ ...waiting("2026-12-24"), to: "Savings", waits: false },
  }
  return [
    // It takes the place of what the app took as given, and another loan is to be paid by the job.
    [
      {
        ...{ ...one, gifts: [given], hasJobRun: false },
        other: { owed: 100_00, paid: 100_00, due: "2026-12-24" },
      },
      { ...entry, way: ["Bike loan", "Savings"] },
    ],
    [
      {
        ...{
          ...one,
          others: [{ from: "Main bank", amount: 100_00, due: "2026-12-24", waits: false }],
        },
        gifts: [waiting("2026-12-24"), waiting(today)],
      },
      { ...entry, onItsDay: true, old: { ...old, plan: "is over" } },
    ],
    [
      { ...one, costs: { rateBps: 1_200, startsOn: "2026-12-24", waits: true } },
      {
        ...{ ...entry, way: ["Bike loan", "Savings"], isEarly: true },
        old: { ...old, plan: "was ended by hand" },
      },
    ],
    [
      {
        ...{ ...one, gifts: [{ ...waiting("2026-12-24"), amount: 200_00 }] },
        others: [{ from: "Main bank", amount: 100_00, due: "2026-12-24", waits: false }],
      },
      {
        ...{ ...entry, way: ["Bike loan", "Savings"], onItsDay: true },
        old: { ...old, plan: "has ended", due: "2026-11-25", isLastOpen: true },
      },
    ],
    // The first date of its plan is open again, and the others before it are left out of the lists.
    [
      one,
      {
        ...entry,
        old: { ...old, plan: "has ended", due: "2026-11-05", isLastOpen: true, isFirstOpen: true },
      },
    ],
  ]
}

it("changes an entry into a gift as if it was deleted and the gift entered", time, async () => {
  await fc.assert(
    fc.property(drawn, wrong, async (all, { way: [from, to], onItsDay, ...typed }) => {
      const index = all.gifts.findIndex((one) => !isRecorded(one))
      const due = typed.isEarly ? "2026-12-27" : all.gifts[index]?.due
      const gifts = all.gifts.map((one, at) => (at === index && due ? { ...one, due } : one))
      const draw = { ...all, gifts }
      const gift = gifts[index]
      fc.pre(gift?.from === "Bike loan")
      const isToMeena =
        gift.to === "Meena" && draw.gifts.findIndex(({ to }) => to === "Meena") === index
      const isRegular = isToMeena && gift.answer.isRegular
      const ends = async (how: "changed" | "deleted") => {
        const drawnStart = startOf(draw, isRegular && typed.isRegularTaken)
        const saidAt = Date.parse(`${today}T06:31:00Z`)
        const start = {
          ...drawnStart,
          items: (drawnStart.items ?? []).map((one) =>
            one.since !== null && typed.isPlanLater ? { ...one, since: saidAt } : one,
          ),
        }
        const past = typed.old && planOfOld({ ...typed, old: typed.old, way: [from, to] })
        const opened = await openMoney({
          ...start,
          ...(past && {
            items: [...start.items, past.item],
            settlements: [...(start.settlements ?? []), ...past.settlements],
            transactions: [past.entry],
          }),
        })
        const app = typed.isWatched ? watched(opened) : opened
        app.clock.today = today
        app.clock.now = Date.parse(`${today}T06:30:00Z`)
        // Without it the loan is still to be paid, by a payment that finds more once the old one is gone.
        if (draw.hasJobRun) await runJob(app)
        const items = (await app.snapshot()).items
        const planned = items.find(({ item }) => item.name === `Gift ${String(index)}`)
        if (planned === undefined) throw new Error("not planned")
        const { item } = planned
        const { input } = typedOn(app, typed.date)
        const [payment] = draw.others
        const monthly =
          typed.isMonthly && draw.costs
            ? { name: "Loan payment", from: "Main bank", due: draw.costs.startsOn }
            : undefined
        const one =
          payment?.from === "Ravi" ? undefined : payment && { ...payment, name: "Payment 0" }
        const pays = typed.isPayment ? (monthly ?? one) : undefined
        const sides = pays
          ? { accountId: idOf(pays.from), toAccountId: loan }
          : { accountId: idOf(from), toAccountId: idOf(to) }
        const isHeld = typed.beforeCheck && typed.date === "2026-12-20"
        const old = {
          ...{ ...input, ...sides, amount: typed.amount },
          ...{ beforeCheck: isHeld, toBeforeCheck: isHeld },
          ...(past && { id: past.entry.id }),
        }
        const { cards } = await app.snapshot()
        const entry = {
          ...{ ...input, accountId: item.accountId, toAccountId: item.toAccountId },
          ...{ amount: gift.amount, date: onItsDay && !typed.isEarly ? gift.due : today },
        }
        const card = cards.find(({ accountId }) => accountId === item.toAccountId)
        const { now } = typedOn(app, entry.date)
        const isAsked =
          card !== undefined && billsAsked(card, { ...entry, ...now }, today).length > 0
        const given = { ...entry, id: old.id, ...(isAsked && { paysBill: null }) }
        try {
          if (past) {
            // It is there already.
          } else if (pays) {
            const settles = { itemId: idOf(pays.name), date: pays.due, result: "paid" } as const
            await app.settle({ ...settles, entry: old })
          } else await app.saveEntry({ ...old, notFor: items.map((one) => one.item.id) })
        } catch (error) {
          // The loan cannot take it, or that payment is made already.
          if (error instanceof AppError) return null
          throw error
        }
        app.clock.now = saidAt + 60_000
        const bill = past
          ? past.isKept && how === "deleted"
            ? "reopened"
            : typed.bill
          : pays && typed.bill
        // To change it is the same before the job has run, which comes first then.
        if (draw.hasJobRun || how === "deleted") await runJob(app)
        const all = async () => ({
          said: said(await app.snapshot()),
          rows: await storedRows(app),
        })
        const before = await all()
        const answers = isRegular ? idOf(regularName) : item.id
        // The app took the gift as given, and the entry paid nothing that was planned.
        const isTaken =
          !past &&
          !pays &&
          (await app.rows("transactions")).some((one) => one.assumed && one.itemId === answers)
        const settles = { itemId: answers, date: gift.due, result: "paid" } as const
        const notFor = items.map((one) => one.item.id)
        const keep = (entry: EntryInput) => {
          const none = { bill: undefined, paysBill: undefined }
          const own = { ...entry, ...none, toAccountId: idOf("Savings") }
          return how === "changed"
            ? app.saveEntry({ ...own, notFor })
            : app.settle({
                itemId: idOf("Old"),
                date: typed.old?.due ?? today,
                result: "paid",
                entry: own,
              })
        }
        const make = (entry: EntryInput) =>
          past?.isKept
            ? keep(entry)
            : isToMeena && !isRegular
              ? app.saveEntry({ ...entry, notFor })
              : app.settle({ ...settles, entry })
        if (how === "deleted") {
          await app.removeEntry({ id: old.id, version: 1, ...(bill && { bill }) })
          await runJob(app)
          await make({ ...given, id: newId() })
        } else {
          const entry = { ...given, version: 1, ...(bill && { bill }) }
          const isSame = past?.item.toAccountId === item.toAccountId
          if (past && !past.isKept && isSame && !(isToMeena && !isRegular)) {
            // It goes on paying what it paid then, and nothing else.
            await expect(make(entry)).rejects.toThrow("pays something else already")
            return null
          }
          const saved = await make(entry)
          if (gift.answer.isUndone) {
            await app.undo(saved)
            const again = await all()
            expect(again.said, "after Undo").toEqual(before.said)
            // What the job would have made of the card is there already then.
            const ofCard = again.rows.filter((row) => !before.rows.includes(row))
            expect(again.rows.length - ofCard.length, "after Undo").toBe(before.rows.length)
            if (draw.hasJobRun) expect(ofCard, "after Undo").toEqual([])
            for (const row of ofCard) expect(row, "after Undo").toContain(idOf("Everyday card"))
            return null
          }
        }
        const then = await all()
        await runJob(app)
        const soon = await all()
        expect(soon.said, "after the job").toEqual(then.said)
        app.clock.today = addDays(today, 1)
        app.clock.now += 86_400_000
        await runJob(app)
        return { then, soon, next: await all(), isTaken }
      }
      const [changed, deleted] = [await ends("changed"), await ends("deleted")]
      if (changed === null || deleted === null) return
      const { isTaken } = deleted
      if (!draw.hasJobRun && isTaken) {
        // What takes the place of what the app took as given is an ordinary change. It leaves what is due
        // for other accounts to the job, which has run in between when it is done by hand.
        const [rows, byHand] = [changed.then.rows, deleted.then.rows]
        const isLeft = (row: string) => !rows.includes(row) && changed.soon.rows.includes(row)
        const left = byHand.filter(isLeft)
        for (const row of left) expect(row, "left to the job").not.toContain(loan)
        deleted.then.rows = byHand.filter((row) => !isLeft(row))
      }
      expect({ ...changed, isTaken }).toEqual(deleted)
    }),
    { numRuns: Math.ceil(cases / 20), examples: rareHouseholds() },
  )
})

/** What somebody says of a transfer that the app took as made: another day, or another amount. */
const corrected = fc.record({
  ...{ amount: hundreds(6), isAsPlanned: fc.boolean(), isForBill: fc.boolean() },
  date: fc.integer({ min: 0, max: 8 }).map((ago) => addDays(today, -ago)),
  /** Only the bank and Ravi pay. Then an answer can lower no figure, but for some interest. */
  isPlain: fc.constantFrom(true, true, false),
  isFree: fc.boolean(),
  /** Interest is added on the day of the gift, so that an earlier day costs some more. */
  isAddedThen: fc.boolean(),
})

it("answers about what it took as given as if that entry was changed", time, async () => {
  await fc.assert(
    fc.property(drawn, corrected, async (all, { date, isForBill, ...typed }) => {
      const [first, ...rest] = all.gifts
      if (first === undefined) return
      // One that the app takes as made on its day.
      const to = ["Everyday card", "Main bank"].includes(first.to) ? first.to : "Savings"
      const gift = { ...first, to, from: "Bike loan" as const, waits: false }
      const others = all.others.map((one) =>
        typed.isPlain && one.from === "Savings" ? { ...one, from: "Main bank" as const } : one,
      )
      const startsOn = typed.isAddedThen ? gift.due : all.costs?.startsOn
      const costs = typed.isFree || !all.costs || !startsOn ? null : { ...all.costs, startsOn }
      const draw = { ...all, others, costs, gifts: [{ ...gift, to }, ...rest] }
      const amount = typed.isAsPlanned ? gift.amount : typed.amount
      const ends = async (how: "answered" | "changed", hasJobRun: boolean) => {
        const app = await openMoney(startOf(draw))
        app.clock.today = today
        app.clock.now = Date.parse(`${today}T06:30:00Z`)
        const byNow = async () => said(withTimePassed(await app.snapshot(), app.clock.now))
        const before = await byNow()
        if (hasJobRun) await runJob(app)
        const snapshot = await app.snapshot()
        const state = snapshot.items.find(({ item }) => item.name === "Gift 0")
        if (state === undefined) throw new Error("not planned")
        const { id: itemId, accountId, toAccountId } = state.item
        const paid = state.settlements.find(({ result }) => result === "paid")
        const made = snapshot.assumed.find(({ id }) => id === paid?.transactionId)
        // The bill of the card may be taken as paid, and then the job asks about it.
        if (hasJobRun && made === undefined) return null
        const { input, now } = typedOn(app, date)
        const entry = { ...input, accountId, toAccountId, amount }
        const card = snapshot.cards.find((one) => one.accountId === toAccountId)
        const isAsked =
          card !== undefined && billsAsked(card, { ...entry, ...now }, today).length > 0
        const own = card && billOn(card.bills, date)?.statementDate
        const paysBill = isForBill && own !== undefined ? own : null
        const given = { ...entry, ...(isAsked && { paysBill }) }
        const settles = { itemId, date: gift.due, result: "paid" } as const
        const match = {
          ...{ id: itemId, item: state.item, due: gift.due, amount: gift.amount },
          ...{ asks: true, isOn: true, isAlike: true, replaces: made ? [made] : [] },
        }
        const shown = () =>
          withPaid(snapshot, {
            ...{ entry: { ...entry, ...now }, before: null, match },
            paysBill: isAsked ? paysBill : undefined,
          })
        try {
          if (how === "answered") await app.settle({ ...settles, entry: given })
          else if (made)
            await app.saveEntry({
              ...{ ...given, id: made.id },
              version:
                (await app.rows("transactions")).find(({ id }) => id === made.id)?.version ?? 0,
            })
        } catch (error) {
          if (error instanceof AppError) return error.message
          throw error
        }
        if (how === "answered") expect(said(await app.snapshot()), "in Add").toEqual(said(shown()))
        const then = await byNow()
        await runJob(app)
        expect(await byNow(), "after the job").toEqual(then)
        return { then, before }
      }
      const [late, changed] = [await ends("answered", true), await ends("changed", true)]
      expect(late).toEqual(changed)
      const soon = await ends("answered", false)
      if (late === null || soon === null) return
      if (typeof late === "string" || typeof soon === "string") {
        expect(soon).toEqual(late)
        return
      }
      // What is given or paid on another day costs another interest, for a few days. No payment of
      // these households is as small as that.
      const interest = draw.costs ? 20_00 : 0
      const apart = (is: readonly number[], than: readonly number[]) =>
        is.map((one, day) => one - (than[day] ?? 0))
      const isNoLess = (is: readonly number[], than: readonly number[], what: string) => {
        expect(Math.min(...apart(is, than)), what).toBeGreaterThanOrEqual(0 - interest)
      }
      // With the job run first, what was paid back stays as it was, so the loan can hold more than was
      // owed. What it gives later uses that up. Without it, that is paid as it was before the answer.
      const least = late.then.map((one, day) =>
        draw.later ? Math.min(one, late.before[day] ?? one) : one,
      )
      isNoLess(soon.then, least, "than with the job before")
      // One that waits is worked out on its own day, and pays nothing when nothing was owed then. So it
      // is when the loan gave later than was said, or before its last look, whose figure had that already.
      // Another one pays then what the loan gives since: one that is due today or on one of the next days.
      const paysNothing = draw.others.some(
        ({ from, waits }) =>
          waits && (date > gift.due || (date < "2026-12-20" && from === "Savings")),
      )
      if (paysNothing) return
      if (amount === gift.amount) {
        isNoLess(soon.then, soon.before, "than before the answer")
        isNoLess(late.then, late.before, "than before the job")
      }
      // Before the last look at the loan its figure had it already, and later it may be paid by less.
      if (date < "2026-12-20" || date > gift.due) return
      // Otherwise no more than what the loan gave differently. When that was less it may have cleared the
      // loan, and then what waits since before does not pay what else the loan is to give.
      // What pays Meena back is planned from it, whatever was drawn.
      const planned = rest
        .filter(({ from, to }) => from === "Bike loan" || to === "Meena")
        .map((one) => one.amount)
      const besides = amount < gift.amount ? planned.reduce((sum, one) => sum + one, 0) : 0
      const most = interest + besides + Math.abs(amount - gift.amount)
      for (const { then, before } of [soon, late]) {
        expect(Math.max(...apart(then, before)), "than before").toBeLessThanOrEqual(most)
      }
    }),
    { numRuns: Math.ceil(cases / 20) },
  )
})
