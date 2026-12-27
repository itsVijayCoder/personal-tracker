import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import {
  balanceOf,
  type BalanceCheck,
  billDays,
  type CardAccount,
  cardBills,
  cardFacts,
  type CardStatement,
  type Entry,
  followBills,
  keptBills,
  latestCheck,
} from "../../src/modules/money/domain"
import { addDays, type DateKey, daysBetween } from "../../src/shared/date"
import { card, entry } from "../fixtures/money"
import { cases, time } from "../properties/check-rows"
import { billsOf, type PlainAnswer, plainCard, type PlainFacts } from "./plain-card"

/* The rule against the plain second version of it, on random cards of three months. */

const today = "2027-01-12"
const first = addDays(today, -100)
/** The start of a day, in the simplest time zone there is. */
const startOf = (day: DateKey) => daysBetween("2026-01-01", day) * 86_400_000

const back = fc.integer({ min: 0, max: 80 })
const amount = fc.integer({ min: 1, max: 40 }).map((some) => some * 100)
/** So many days after the day that it is about. Most things are typed at once. */
const late = fc.oneof({ weight: 3, arbitrary: fc.constant(0) }, fc.integer({ min: 0, max: 40 }))
const days = fc.integer({ min: 1, max: 28 })

const drawn = fc.record({
  terms: fc.array(
    fc.record({ statementDay: days, dueDay: days, isPaidByBank: fc.boolean(), back }),
    { minLength: 1, maxLength: 3 },
  ),
  entries: fc.array(
    fc.record({
      what: fc.constantFrom("bought", "bought", "came back", "was paid to it"),
      ...{ amount, back, late, isForElse: fc.boolean(), isInCheck: fc.boolean() },
      wasLeftOut: fc.boolean(),
    }),
    { maxLength: 9 },
  ),
  checks: fc.array(fc.record({ amount, back }), { maxLength: 2 }),
  isKnownFromStart: fc.oneof({ weight: 4, arbitrary: fc.constant(true) }, fc.boolean()),
  confirmed: fc.array(fc.record({ amount, bill: fc.nat(2), late }), { maxLength: 2 }),
  notOut: fc.array(fc.nat(2), { maxLength: 1 }),
})

/** The facts for the plain version, in the order in which somebody typed them. */
function plainOf(draw: typeof drawn extends fc.Arbitrary<infer Draw> ? Draw : never): PlainFacts {
  const [start, ...changes] = draw.terms.toSorted((a, b) => b.back - a.back)
  if (start === undefined) throw new Error("no terms")
  const terms = [
    { ...start, from: first },
    ...changes.map((one) => ({ ...one, from: addDays(today, -one.back) })),
  ]
  const bills = billsOf({ terms, today }, first).toReversed()
  let order = 0
  /** The moment of typing: its day, and its place among everything of that day. */
  const typing = (day: DateKey, after: number) => {
    const wanted = addDays(day, after)
    const typedOn = wanted > today ? today : wanted
    return { typedOn, typed: startOf(typedOn) + ++order }
  }
  const statements = draw.confirmed.flatMap((one) => {
    const day = bills[one.bill]?.day
    return day === undefined ? [] : [{ day, amount: one.amount, ...typing(day, one.late + 1) }]
  })
  const confirmed = statements.filter(
    ({ day }, index) => statements.findIndex((one) => one.day === day) === index,
  )
  const checks = draw.checks.map(({ amount, back }) => {
    const day = addDays(today, -back)
    return { day, amount, ...typing(day, 0) }
  })
  return {
    ...{ today, terms, confirmed },
    entries: draw.entries.map(({ what, amount, back, late, isForElse, isInCheck, wasLeftOut }) => {
      const day = addDays(today, -back)
      const { typed } = typing(day, late)
      const statement = confirmed.find((one) => day <= one.day && day >= addDays(one.day, -5))
      const leftOutOf = what === "bought" && wasLeftOut ? (statement?.day ?? null) : null
      return { what, amount, day, typed, isForElse, isInCheck, isInBankCheck: false, leftOutOf }
    }),
    checks: draw.isKnownFromStart
      ? [{ day: first, amount: 0, typed: 0, typedOn: first }, ...checks]
      : checks,
    notOut: draw.notOut.flatMap((bill) => bills[bill]?.day ?? []),
    bank: { day: first, amount: 0, typed: 0, typedOn: first },
  }
}

const cardWith = (terms: PlainFacts["terms"][number]): CardAccount => ({
  ...card,
  card: { ...terms, paidFromId: terms.isPaidByBank ? "bank" : "second" },
})

/** The same card as it is stored, with what is kept of its bills each time its terms change. */
function recordOf({ terms, entries, checks, confirmed, notOut }: PlainFacts) {
  const rows = new Map<DateKey, CardStatement>()
  const keep = (row: Pick<CardStatement, "statementDate"> & Partial<CardStatement>) => {
    const before = rows.get(row.statementDate)
    rows.set(row.statementDate, {
      ...{ accountId: "card", dueDate: today, endsOn: null, paidFromId: null, amount: 0 },
      ...{ confirmed: false, reopened: false, ...before, ...row },
    })
  }
  let [now] = terms
  for (const next of terms.slice(1)) {
    if (now === undefined) break
    const bills = billDays(cardWith(now), [...rows.values()], next.from)
    keptBills(bills, cardWith(next).card, next.from).forEach(keep)
    now = next
  }
  if (now === undefined) throw new Error("no terms")
  const account = cardWith(now)
  const bills = billDays(account, [...rows.values()], today)
  for (const { statementDate, dueDate } of bills) {
    const statement = confirmed.find(({ day }) => day === statementDate)
    if (statement) keep({ statementDate, dueDate, amount: statement.amount, confirmed: true })
    if (notOut.includes(statementDate)) keep({ statementDate, dueDate, reopened: true })
  }
  const kinds = { bought: "out", "came back": "back", "was paid to it": "move" } as const
  return {
    account,
    statements: [...rows.values()],
    checks: [
      ...checks.map((one) => ({ ...one, ofStatement: false })),
      ...confirmed.map((one) => ({ ...one, ofStatement: true })),
    ].map(({ day, amount, typed, ofStatement }): BalanceCheck => {
      return { accountId: "card", amount: 0 - amount, date: day, checkedAt: typed, ofStatement }
    }),
    entries: entries.map((one, index): Entry => {
      const isPaid = one.what === "was paid to it"
      return entry({
        ...{ id: String(index), kind: kinds[one.what], amount: one.amount, date: one.day },
        ...{ accountId: isPaid ? "bank" : "card", toAccountId: isPaid ? "card" : null },
        ...{ enteredAt: one.typed, notForBill: one.isForElse, nextBill: one.leftOutOf !== null },
        ...{ beforeCheck: !isPaid && one.isInCheck, toBeforeCheck: isPaid && one.isInCheck },
      })
    }),
  }
}

/** What has to come up often enough, or the comparison says little. */
const kinds = ["both assumed", "older assumed", "newer assumed", "open", "in credit"] as const
const rare = 0.02
function kindsOf({ terms }: PlainFacts, { assumed, left, card: held }: PlainAnswer) {
  const older = billsOf({ terms, today }, first).at(-2)?.due
  const isOlder = assumed.some(({ day }) => day === older)
  const isSeen: Record<(typeof kinds)[number], boolean> = {
    "both assumed": assumed.length === 2,
    "older assumed": assumed.length === 1 && isOlder,
    "newer assumed": assumed.length === 1 && !isOlder,
    open: left > 0,
    "in credit": held > 0,
  }
  return kinds.filter((kind) => isSeen[kind])
}

const overAt = (day: DateKey) => startOf(addDays(day, 1))

describe("the bills of a random card", () => {
  it("are what the plain version says", time, async ({ annotate }) => {
    const seen = new Map<string, number>()
    await fc.assert(
      fc.property(drawn, (draw) => {
        const plain = plainOf(draw)
        const record = recordOf(plain)
        const facts = cardFacts(record, today, overAt)
        const steps = followBills(facts, [], today)
        const guesses = steps.flatMap(({ after }) => after ?? [])
        const last = latestCheck(record.checks)
        const { card: held, assumed, left } = plainCard(plain)
        for (const kind of kindsOf(plain, plainCard(plain))) {
          seen.set(kind, (seen.get(kind) ?? 0) + 1)
        }
        expect({
          assumed: guesses.map(({ date: day, amount }) => ({ day, amount })),
          left: cardBills(facts, today).at(-1)?.left ?? 0,
          card: last && balanceOf(record.account, last, [...record.entries, ...guesses], today),
        }).toEqual({ assumed, left, card: last && held })
      }),
      { numRuns: cases },
    )
    await annotate(JSON.stringify(Object.fromEntries(seen)))
    expect(kinds.filter((kind) => (seen.get(kind) ?? 0) < rare * cases)).toEqual([])
  })
})
