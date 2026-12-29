import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { billOn, billsAsked, cardBills, type Entry } from "../../src/modules/money/domain"
import type { Item, MoneySnapshot } from "../../src/modules/timeline/domain"
import { addDays, addMonths, type DateKey, daysBetween } from "../../src/shared/date"
import { newId } from "../../src/shared/id"
import { runJob } from "../card-bills/play"
import {
  accountRow,
  cardRow,
  checkRow,
  entryRow,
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
 * accounts that count hold in the end is no less than was said, but for two amounts that the answer
 * itself brings:
 *
 * - "Not for the bill" pays more than the bill. The payment is left on the card as credit.
 * - A bill that was taken as paid turns out not to have been, and what was assumed for it does not
 *   come back to these accounts: another one had paid it, or they were looked at since.
 */

const answers = ["this bill", "the earlier one", "not for the bill", "skipped"] as const
interface Manner {
  answer: (typeof answers)[number]
  /** Once the bill in whose time it is was due, so that the job has taken all of it. */
  isLate: boolean
  /** What somebody says of the day of the payment: that it was the planned one, or this one. */
  onItsDay: boolean
}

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

/** Gives one answer, as the Add screen sends it. Says what it brings that no plan could know. */
async function give(
  app: MoneyApp,
  { item, due }: { item: Item; due: DateKey },
  { answer, onItsDay }: Manner,
) {
  const before = await app.snapshot()
  const facts = factsOf(before, item.toAccountId)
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
  if (answer === "skipped") {
    await app.settle({ ...settle, result: "skipped" })
    return { answer, credit: 0, notBack: 0 }
  }
  const [said, paysBill] =
    answer === "the earlier one" && older !== undefined
      ? [answer, older.statementDate]
      : answer === "not for the bill" && isOwnAsked
        ? [answer, null]
        : (["this bill", offered.length === 0 ? undefined : own] as const)
  await app.settle({
    ...{ ...settle, result: "paid" },
    entry: { ...payment, version: 0, ...(paysBill !== undefined && { paysBill }) },
  })
  const leaves = counts(accountId) ? amount : 0
  const taken = offered.find(({ statementDate }) => statementDate === paysBill)?.taken ?? 0
  const cameBack = inHand(await app.snapshot()) - inHand(before) + leaves
  return {
    answer: said,
    credit: said === "not for the bill" ? leaves : 0,
    notBack: Math.max(0, taken - cameBack),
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
      given.push(await give(app, next, manner))
    }
    await runJob(app)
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

const total = (all: readonly number[]) => all.reduce((sum, one) => sum + one, 0)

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
      const now = Date.parse(`${today}T06:30:00Z`)
      const lived = await live(start, now, { ...manner, answer })
      expect(lived).toMatchObject({ said: 7_500_00, held, given: [{ answer }] })
    }
  })

  it("ends with no less than was said, whatever is answered", time, async ({ annotate }) => {
    // What somebody said has not happened yet is not over by the end.
    const settled = anyHousehold.filter(({ world }) =>
      world.plans.every(({ is }) => is !== "waits"),
    )
    const seen: Partial<Record<string, number>> = {}
    const count = (what: string) => (seen[what] = (seen[what] ?? 0) + 1)
    const manner: fc.Arbitrary<Manner> = fc.record({
      ...{ answer: fc.constantFrom(...answers), isLate: fc.boolean(), onItsDay: fc.boolean() },
    })
    await fc.assert(
      fc.property(settled, manner, async ({ world, start }, how) => {
        const { said, held, given } = await live(start, momentOf(world), how)
        for (const { answer } of given) count(answer)
        if (held < said) count(`less after ${how.answer}`)
        const known = total(given.map(({ credit, notBack }) => credit + notBack))
        expect(held, JSON.stringify(given)).toBeGreaterThanOrEqual(said - known)
        if (how.answer === "skipped") expect(held).toBeGreaterThanOrEqual(said)
      }),
      { numRuns: Math.ceil(cases / 20) },
    )
    await annotate(JSON.stringify(seen))
  })
})
