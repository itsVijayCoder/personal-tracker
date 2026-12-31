import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { billOn, billsAsked, cardBills, type Entry } from "../../src/modules/money/domain"
import type { Item, MoneySnapshot } from "../../src/modules/timeline/domain"
import { addDays, addMonths, type DateKey, daysBetween } from "../../src/shared/date"
import { newId } from "../../src/shared/id"
import { runJob } from "../card-bills/play"
import {
  accountRow,
  billRow,
  cardRow,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  startCategories,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { type MoneyApp, openMoney } from "../memory/money-app"
import type { Start } from "../memory/world"
import { cases, time } from "../properties/check-rows"
import { anyHousehold, bank, cards, cash, counts, holdsIn, saidOf } from "./nights"
import { momentOf, today } from "./random-world"

/*
 * A payment to a card that the app has to ask about is on the horizon with only the rest of the bill
 * beside it. Whatever somebody answers, at once or when the whole bill was taken already, what the
 * accounts that count hold in the end is no less than was said, but for amounts that the answer
 * itself brings:
 *
 * - The payment is not for the bill of its day. It leaves besides, and is on the card as credit until
 *   something is bought. That is so when somebody says "not for the bill", when they say that it went
 *   out after the bill was due, and when they had looked at the card since.
 * - A bill that was taken as paid turns out not to have been, and what was assumed for it does not
 *   come back to these accounts: another one had paid it, or they were looked at since.
 */

const answers = ["this bill", "the earlier one", "not for the bill", "skipped"] as const
type Answer = (typeof answers)[number]
interface Manner {
  answer: Answer
  /** What is said of the first payment, of the second and so on, where they differ. */
  each?: readonly Answer[]
  /** Once the bill in whose time it is was due, so that the job has taken all of it. */
  isLate: boolean
  /** What somebody says of the day of the payment: that it was the planned one, or this one. */
  onItsDay: boolean
}

const some = fc.integer({ min: 1, max: 40 }).map((hundreds) => hundreds * 100_00)
const total = (all: readonly number[]) => all.reduce((sum, one) => sum + one, 0)
const until = addDays(today, 135)
const inHand = (snapshot: MoneySnapshot) => holdsIn(snapshot, bank) + holdsIn(snapshot, cash)
const factsOf = (snapshot: MoneySnapshot, cardId: string | null) => {
  const facts = snapshot.cards.find(({ accountId }) => accountId === cardId)
  if (facts === undefined) throw new Error("no card")
  return facts
}

/** The planned payments to a card that wait for an answer. */
const asked = ({ items }: MoneySnapshot) =>
  items.flatMap(({ item, settlements }) =>
    cards.some((id) => id === item.toAccountId)
      ? settlements.flatMap(({ result, date: due }) =>
          result === "reopened" ? [{ item, due, key: `${item.id} ${due}` }] : [],
        )
      : [],
  )

/** The payments to cards that nobody entered. */
const assumedIn = async (app: MoneyApp) =>
  (await app.rows("transactions")).filter(({ kind, assumed }) => kind === "move" && assumed)

/** Gives one answer, as the Add screen sends it. Says what it brings that no plan could know. */
async function give(
  app: MoneyApp,
  { item, due }: { item: Item; due: DateKey },
  { answer, onItsDay }: Manner,
) {
  const facts = factsOf(await app.snapshot(), item.toAccountId)
  const before = await assumedIn(app)
  const { accountId, toAccountId, amount } = item
  const payment = {
    ...{ id: newId(), kind: "move" as const, accountId, toAccountId, amount, note: "" },
    ...{ date: onItsDay ? due : app.clock.today, categoryId: null },
    ...{ beforeCheck: false, toBeforeCheck: false },
  }
  const entry: Entry = {
    ...payment,
    ...{ enteredAt: app.clock.now, itemId: null, goalId: null },
    ...{ assumed: false, nextBill: false, notForBill: false },
  }
  const own = billOn(facts.bills, payment.date)?.statementDate
  const offered = billsAsked(facts, entry, app.clock.today).map(({ bill }) => bill)
  const older = offered.find(({ statementDate }) => statementDate !== own)
  const isOwnAsked = offered.some(({ statementDate }) => statementDate === own)
  const settle = { itemId: item.id, date: due }
  const skip = async () => {
    await app.settle({ ...settle, result: "skipped" })
    return { answer: "skipped", credit: 0, notBack: 0 }
  }
  if (answer === "skipped") return skip()
  const [said, paysBill] =
    answer === "the earlier one" && older !== undefined
      ? [answer, older.statementDate]
      : answer === "not for the bill" && isOwnAsked
        ? [answer, null]
        : (["this bill", offered.length === 0 ? undefined : own] as const)
  try {
    await app.settle({
      ...{ ...settle, result: "paid" },
      entry: { ...payment, version: 0, ...(paysBill !== undefined && { paysBill }) },
    })
  } catch (error) {
    // A bill from before the last two takes no payment any more.
    if (!String(error).includes("was taken as paid")) throw error
    return skip()
  }

  const checks = await app.rows("balanceChecks")
  const isLooked = (id: string, since: DateKey) =>
    checks.some((check) => check.accountId === id && check.date >= since)
  const meant = billOn(facts.bills, due)
  const isAfter = meant !== undefined && due <= meant.dueDate && payment.date > meant.dueDate
  const isBesides =
    said === "not for the bill" || isAfter || isLooked(entry.toAccountId ?? "", payment.date)
  const after = await assumedIn(app)
  const notBack = before
    .filter((one) => !counts(one.accountId) || isLooked(one.accountId, one.date))
    .map((one) => one.amount - (after.find(({ id }) => id === one.id)?.amount ?? 0))
  return {
    answer: said,
    credit: isBesides && counts(accountId) ? amount : 0,
    notBack: total(notBack.filter((gone) => gone > 0)),
  }
}

/** Lives through the days, answers each question in one manner, and compares the end. */
async function live(start: Start, now: number, manner: Manner) {
  const app = await openMoney(start)
  app.clock.now = now
  const wakeUp = async (date: DateKey) => {
    app.clock.now += daysBetween(app.clock.today, date) * 86_400_000
    app.clock.today = date
    await runJob(app)
  }
  await wakeUp(today)
  const end = addDays(until, -1)
  const said = saidOf(await app.snapshot(), end).get(end)?.balance ?? Number.NaN

  const given: Awaited<ReturnType<typeof give>>[] = []
  const answerOn = new Map<string, DateKey>()
  for (const date of morningsOf(start)) {
    await wakeUp(date)
    const before = given.length
    for (;;) {
      const snapshot = await app.snapshot()
      const next = asked(snapshot).find(({ item, due, key }) => {
        const own = billOn(factsOf(snapshot, item.toAccountId).bills, due)
        const isOver = own === undefined || own.dueDate < date
        if (!answerOn.has(key)) {
          answerOn.set(key, manner.isLate && !isOver ? addDays(own.dueDate, 1) : date)
        }
        return (answerOn.get(key) ?? date) <= date
      })
      if (next === undefined) break
      const answer = manner.each?.[given.length] ?? manner.answer
      given.push(await give(app, next, { ...manner, answer }))
    }
    if (given.length > before) await runJob(app)
  }

  const last = await app.snapshot()
  // What still waits for a person has left the horizon.
  const waiting = last.cards
    .flatMap((facts) => cardBills(facts, until))
    .filter(({ left, paidFromId, dueDate }) => left > 0 && counts(paidFromId) && dueDate < until)
    .reduce((sum, { left }) => sum + left, 0)
  return { said, held: inHand(last) - waiting, given }
}

/** The mornings after each day on which something can have changed. */
function morningsOf({ accounts = [], items = [] }: Start): DateKey[] {
  const days = new Set<DateKey>([until])
  for (const { statementDay, dueDay } of accounts) {
    if (statementDay === null || dueDay === null) continue
    for (let month = 0; month < 6; month++) {
      days.add(addDays(addMonths(today, month, statementDay), 1))
      days.add(addDays(addMonths(today, month, dueDay), 1))
    }
  }
  for (const { startsOn, rule } of items) {
    for (let step = 0; step < 140; step++) {
      const day =
        rule.repeats === "month"
          ? addMonths(startsOn, Math.min(step, 11))
          : addDays(startsOn, rule.repeats === "week" ? step * 7 * rule.every : 0)
      days.add(addDays(day, 1))
    }
  }
  return [...days].filter((day) => day > today && day <= until).toSorted()
}

/**
 * A card whose older bill was just taken as paid, perhaps from another account than pays the card now.
 * So every payment to it in the days after is asked about.
 */
const justTaken: fc.Arbitrary<Start> = fc
  .record({
    ...{ older: some, dueDay: fc.integer({ min: 14, max: 23 }) },
    // Before the newer statement and after it.
    bought: fc.array(fc.record({ amount: some, on: fc.integer({ min: 9, max: 25 }) }), {
      ...{ minLength: 1, maxLength: 3 },
    }),
    madeFor: fc.constantFrom("Savings", "Savings", "Cash", "Main bank"),
    payer: fc.constantFrom("Main bank", "Main bank", "Savings", "Cash"),
    planned: fc.array(
      fc.record({
        from: fc.constantFrom("Main bank", "Main bank", "Cash", "Savings"),
        ...{ amount: some, ahead: fc.integer({ min: 0, max: 45 }) },
      }),
      { minLength: 1, maxLength: 3 },
    ),
  })
  .map(({ older, bought, dueDay, madeFor, payer, planned }) => {
    const [statementDate, dueDate] = [
      addMonths("2026-11-01", 0, dueDay + 1),
      addMonths("2026-12-01", 0, dueDay),
    ]
    const [opened, checkedAt] = ["2026-12-01", 1] as const
    return {
      accountTypes: startTypes,
      accounts: [
        accountRow("Main bank"),
        accountRow("Cash", { typeId: typeOf("Cash").id }),
        accountRow("Savings", { typeId: typeOf("Savings").id }),
        cardRow("Everyday card", { statementDay: dueDay + 1, dueDay, paidFromId: idOf(payer) }),
      ],
      balanceChecks: [
        checkRow("Main bank", 90_000_00, { date: opened, checkedAt }),
        checkRow("Cash", 90_000_00, { date: opened, checkedAt }),
        checkRow("Savings", 90_000_00, { date: opened, checkedAt }),
        checkRow("Everyday card", -older, { date: "2026-11-10", checkedAt }),
      ],
      cardStatements: [
        billRow("Everyday card", {
          ...{ statementDate, dueDate, endsOn: addDays(dueDate, 1), paidFromId: idOf(madeFor) },
          ...{ amount: 0, confirmed: false },
        }),
      ],
      transactions: bought.map(({ amount, on }, index) =>
        entryRow(`Shoes ${String(index)}`, {
          ...{ accountId: cards[0], amount, date: addMonths("2026-12-01", 0, on) },
        }),
      ),
      items: planned.map(({ from, amount, ahead }, index) =>
        itemRow(`Payment ${String(index)}`, {
          ...{ entryKind: "move", label: "move", accountId: idOf(from), toAccountId: cards[0] },
          ...{ amount, startsOn: addDays(today, ahead), rule: { repeats: "once" } },
        }),
      ),
    }
  })

describe("a payment to a card that is asked about", () => {
  // The bank holds ₹2,500 once ₹2,000 was taken for December. ₹3,000 is owed since, and ₹1,000 of it
  // is planned from the other account before the due day.
  const start: Start = {
    ...{ accountTypes: startTypes, categories: startCategories },
    accounts: [
      accountRow("Main bank"),
      accountRow("Cash", { typeId: typeOf("Cash").id }),
      cardRow("Everyday card", { statementDay: 1, dueDay: 10 }),
    ],
    balanceChecks: [
      checkRow("Main bank", 4_500_00, { date: "2026-12-01", checkedAt: 1 }),
      checkRow("Cash", 8_000_00, { date: "2026-12-01", checkedAt: 1 }),
      checkRow("Everyday card", -2_000_00, { date: "2026-11-25", checkedAt: 1 }),
    ],
    transactions: [
      entryRow("Shoes", { accountId: cards[0], amount: 3_000_00, date: "2026-12-20" }),
    ],
    items: [
      itemRow("Part of the bill", {
        ...{ entryKind: "move", label: "move", accountId: cash, toAccountId: cards[0] },
        ...{ amount: 1_000_00, startsOn: "2027-01-05", rule: { repeats: "once" } },
      }),
    ],
  }
  const now = Date.parse(`${today}T06:30:00Z`)
  const manners = [false, true].flatMap((isLate) =>
    [false, true].map((onItsDay) => ({ isLate, onItsDay })),
  )

  it.each([
    ["this bill", 7_500_00],
    ["the earlier one", 7_500_00],
    ["skipped", 7_500_00],
    // ₹1,000 is left on the card, for what is bought next.
    ["not for the bill", 6_500_00],
  ] as const)("ends as it was said after the answer %s", async (answer, held) => {
    for (const manner of manners) {
      const lived = await live(start, now, { ...manner, answer })
      expect(lived).toMatchObject({ said: 7_500_00, held, given: [{ answer }] })
    }
  })

  it("leaves besides the bill only when somebody says that it went out after it", async () => {
    // Both days are the 10th. On 11 February ₹3,000 was taken for the bill, and the payment of the
    // 8th may still be a part of it. The one of 10 March is all that is owed by then.
    const pays = (name: string, startsOn: DateKey) =>
      itemRow(name, {
        ...{ entryKind: "move", label: "move", accountId: bank, toAccountId: cards[0] },
        ...{ amount: 1_000_00, startsOn, rule: { repeats: "once" } },
      })
    const sameDay: Start = {
      ...start,
      accounts: [
        ...(start.accounts ?? []).slice(0, 2),
        cardRow("Everyday card", { statementDay: 10, dueDay: 10 }),
      ],
      balanceChecks: [
        checkRow("Main bank", 12_000_00, { date: "2026-12-01", checkedAt: 1 }),
        checkRow("Cash", 500_00, { date: "2026-12-01", checkedAt: 1 }),
        checkRow("Everyday card", -2_000_00, { date: "2026-12-01", checkedAt: 1 }),
      ],
      items: [
        pays("Part of the bill", "2027-02-08"),
        itemRow("Food", {
          ...{ accountId: cards[0], amount: 1_000_00, startsOn: "2027-02-09" },
          rule: { repeats: "once" },
        }),
        pays("The next one", "2027-03-10"),
      ],
    }
    for (const manner of manners) {
      const { said, held } = await live(sameDay, now, { ...manner, answer: "this bill" })
      const isAfter = manner.isLate && !manner.onItsDay
      expect({ said, held }).toEqual({ said: 6_500_00, held: isAfter ? 5_500_00 : 6_500_00 })
    }
  })

  it("has a loan pay for it on its day, and what is planned for the loan pay that back", async () => {
    // On the 24th ₹1,000 pays the loan off, and ₹300 more finds nothing to pay. If the ₹200 went from
    // the loan to the card that day, as was planned, the ₹300 pays them.
    const pays = (name: string, from: string, to: string, amount: number) =>
      itemRow(name, {
        ...{ entryKind: "move", label: "move", accountId: idOf(from), toAccountId: idOf(to) },
        ...{ amount, startsOn: "2026-12-24", rule: { repeats: "once" } },
      })
    const cleared: Start = {
      ...start,
      accounts: [
        accountRow("Main bank"),
        accountRow("Cash", { typeId: typeOf("Cash").id }),
        accountRow("Bike loan", { typeId: typeOf("Loan").id }),
        cardRow("Everyday card", { statementDay: 1, dueDay: 18 }),
      ],
      balanceChecks: [
        checkRow("Main bank", 9_000_00, { date: "2026-12-20", checkedAt: 1 }),
        checkRow("Cash", 0, { date: "2026-12-20", checkedAt: 1 }),
        checkRow("Bike loan", -1_000_00, { date: "2026-12-20", checkedAt: 1 }),
        checkRow("Everyday card", -200_00, { date: "2026-11-15", checkedAt: 1 }),
      ],
      transactions: [],
      items: [
        pays("Payment A", "Main bank", "Bike loan", 1_000_00),
        pays("From the loan", "Bike loan", "Everyday card", 200_00),
        pays("Payment B", "Main bank", "Bike loan", 300_00),
        itemRow("Loan payment", {
          ...{ entryKind: "move", label: "loan", rateBps: 0, startsOn: "2027-06-05" },
          ...{ accountId: bank, toAccountId: idOf("Bike loan"), amount: 500_00 },
        }),
      ],
    }
    for (const answer of answers) {
      const { said, held } = await live(cleared, now, { answer, isLate: false, onItsDay: true })
      expect({ answer, said, held }).toEqual({
        ...{ answer, said: 7_800_00 },
        held: answer === "skipped" ? 8_000_00 : 7_800_00,
      })
    }
  })

  it.for([...answers, "any of them"] as const)(
    "ends with no less than was said after the answer %s",
    time,
    async (answer, { annotate }) => {
      // What somebody said has not happened yet is not over by the end.
      const settled = anyHousehold.filter(({ world }) =>
        world.plans.every(({ is }) => is !== "waits"),
      )
      const any = settled.map(({ world, start }) => ({ start, now: momentOf(world) }))
      const starts = fc.oneof(
        { weight: 2, arbitrary: any },
        { weight: 1, arbitrary: justTaken.map((start) => ({ start, now })) },
      )
      const seen: Partial<Record<string, number>> = {}
      const count = (what: string) => (seen[what] = (seen[what] ?? 0) + 1)
      const manner: fc.Arbitrary<Manner> = fc.record({
        ...{ isLate: fc.boolean(), onItsDay: fc.boolean() },
        ...(answer === "any of them"
          ? {
              answer: fc.constantFrom(...answers),
              each: fc.array(fc.constantFrom(...answers), { maxLength: 6, size: "max" }),
            }
          : { answer: fc.constant(answer) }),
      })
      await fc.assert(
        fc.property(starts, manner, async ({ start, now }, how) => {
          const { said, held, given } = await live(start, now, how)
          for (const { answer } of given) count(answer)
          if (held < said) count(`less after ${how.answer}`)
          const known = total(given.map(({ credit, notBack }) => credit + notBack))
          expect(held, JSON.stringify(given)).toBeGreaterThanOrEqual(said - known)
          if (answer === "skipped") expect(held).toBeGreaterThanOrEqual(said)
        }),
        { numRuns: Math.ceil(cases / 20 / answers.length) },
      )
      await annotate(JSON.stringify(seen))
    },
  )
})
