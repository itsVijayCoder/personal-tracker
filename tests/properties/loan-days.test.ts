import * as fc from "fast-check"
import { expect, it } from "vitest"
import { type Entry, type Loan, loanHolds, mostTaken, payoff } from "../../src/modules/money/domain"
import { balanceFrom } from "../../src/modules/money/domain/balance"
import { loanBalances } from "../../src/modules/money/domain/history"
import { nextOn } from "../../src/modules/money/domain/month-day"
import { debtOf, type Item, type ItemState } from "../../src/modules/timeline/domain"
import { loansAfterToday, plannedUntil } from "../../src/modules/timeline/domain/movements"
import { addDays, addMonths, type DateKey } from "../../src/shared/date"
import { at, bank, check, entry, loan as anyLoan, savings } from "../fixtures/money"
import { holds, item, snapshot } from "../fixtures/timeline"
import { cases, time } from "./check-rows"
import { type PlainDay, plainLoan, type PlainMove } from "./plain-loan"

/*
 * Everything that says what is owed on a loan, compared with one slow calculation that shares no code
 * with it: what it holds on a day, what it held at the end of each month, the most that a payment can
 * take, what is planned for it, and when it is gone. Its terms change, often with months between them
 * in which nothing is to be paid. Money moves in that time as in any other.
 */

const checked: DateKey = "2026-12-05"
const amounts = fc.oneof(
  fc.integer({ min: 1, max: 9 }).map((one) => one * 100_00),
  fc.integer({ min: 1, max: 9_000_00 }),
)
const terms = fc.record({
  rateBps: fc.constantFrom(null, 0, 900, 1_200, 1_200, 3_600),
  day: fc.constantFrom(1, 5, 5, 20, 28),
})
const drawn = fc.record({
  // Often nothing is owed for now.
  owed: fc.oneof(fc.constant(0), amounts),
  first: terms,
  /** How long the ones before held, and how many months nothing was to be paid after that. */
  then: fc.array(fc.record({ terms, held: fc.nat(3), left: fc.constantFrom(0, 1, 2, 5, 13) }), {
    maxLength: 2,
  }),
  /** Two of the days more often than others, so that two changes meet on one. */
  moves: fc.array(
    fc.record({
      ...{ amount: amounts, isPaid: fc.boolean() },
      after: fc.oneof(fc.constantFrom(0, 62, 300), fc.nat(600)),
      /** So many days before its last terms begin instead, where several changes meet in a month. */
      before: fc.option(fc.integer({ min: 1, max: 40 })),
    }),
    { maxLength: 6 },
  ),
  /** The day on which somebody asks. */
  asked: fc.oneof(fc.constantFrom(0, 62, 300), fc.nat(500)),
  payment: amounts,
  /** Something that the loan gave is said to wait still, since so many days. */
  waits: fc.option(fc.record({ amount: amounts, ago: fc.integer({ min: 1, max: 90 }) })),
})
type Drawn = typeof drawn extends fc.Arbitrary<infer T> ? T : never

function termsOf({ first, then }: Drawn): Loan {
  let now: Loan = { rateBps: first.rateBps, paymentDay: first.day, since: null, earlier: [] }
  let from = checked
  for (const { terms, held, left } of then) {
    // They end on any day, as a loan can be closed on any.
    const until = addDays(nextOn(now.paymentDay, addMonths(from, held)), left * 3)
    const since = nextOn(terms.day, addMonths(until, left))
    const { earlier, ...before } = now
    now = {
      ...{ rateBps: terms.rateBps, paymentDay: terms.day, since },
      earlier: [...earlier, { ...before, until }],
    }
    from = since
  }
  return now
}

const inTime = (a: PlainMove, b: PlainMove) =>
  a.on === b.on ? a.change - b.change : a.on < b.on ? -1 : 1
const entryOf = ({ on, change }: PlainMove, index: number): Entry =>
  entry({
    ...{ id: `moved ${String(index)}`, kind: "move", date: on, amount: Math.abs(change) },
    enteredAt: at(31, 23) + index,
    ...(change > 0
      ? { accountId: "bank", toAccountId: "loan" }
      : { accountId: "loan", toAccountId: "savings" }),
  })

it("every figure of a loan is what day after day comes to", time, async () => {
  const seen = new Map<string, number>()
  const count = (what: string, is = true) => {
    if (is) seen.set(what, (seen.get(what) ?? 0) + 1)
  }
  await fc.assert(
    fc.property(drawn, (one) => {
      const loan = termsOf(one)
      const account = { ...anyLoan, loan }
      const about = check({
        ...{ accountId: "loan", amount: 0 - one.owed, date: checked, checkedAt: at(5, 10) },
      })
      const today = addDays(checked, one.asked)
      const moves = one.moves
        .map(({ amount, isPaid, after, before }) => {
          const near = before && loan.since && addDays(loan.since, -before)
          const on = near && near > checked ? near : addDays(checked, after)
          return { on, change: isPaid ? amount : -amount }
        })
        .toSorted(inTime)
      const plain = (all: readonly PlainMove[]) => {
        const days = plainLoan(loan, { date: checked, owed: one.owed }, all)
        const known = new Map<DateKey, PlainDay>()
        return (on: DateKey): PlainDay => {
          for (let is = known.get(on); ; is = known.get(on)) {
            if (is !== undefined) return is
            const { value } = days.next()
            known.set(value.day, value)
          }
        }
      }

      // What it holds, on each day, asked each day and only once.
      const is = plain(moves)
      const entries = moves.map(entryOf)
      const holdsOn = balanceFrom(account, about, entries)
      const end = addDays(checked, 640)
      for (let day = checked; day <= end; day = addDays(day, 1)) {
        const owed = is(day).owed
        expect(holdsOn(day) + owed, `what it holds on ${day}`).toBe(0)
      }
      const days = [today, ...moves.map(({ on }) => on), ...(loan.since ? [loan.since] : [])]
      for (const day of days) {
        const until = { moves: moves.filter(({ on }) => on <= day), today: day }
        expect(loanHolds(loan, about, until) + is(day).owed, `the same by ${day}`).toBe(0)
        expect(balanceFrom(account, about, entries)(day) + is(day).owed, "asked once").toBe(0)
      }

      // At the end of each month.
      const months = Array.from({ length: 20 }, (_, index) => {
        const start = addMonths("2026-12-01", index)
        return { start, end: addDays(addMonths(start, 1), -1) }
      })
      const ends = loanBalances(account, [about], entries, months)
      expect(ends.map((held) => 0 - (held ?? Number.NaN))).toEqual(
        months.map(({ end }) => is(end).owed),
      )

      // The most that a payment takes on a day, with what moved before and since.
      const past = moves.filter(({ on }) => on <= today)
      const paidOn = past[0]?.on ?? today
      const without = past.slice(1)
      const payment = { on: paidOn, change: one.payment }
      const most = mostTaken(loan, about, { moves: without, payment })
      const isTooMuch = (amount: number) => {
        const then = plain([...without, { on: paidOn, change: amount }].toSorted(inTime))
        return [paidOn, ...without.map(({ on }) => on).filter((on) => on > paidOn)].some(
          (on) => then(on).owed < 0,
        )
      }
      if (most > 0) expect(isTooMuch(most), "no more than is owed").toBe(false)
      if (most < one.payment) expect(isTooMuch(most + 1), "and no less").toBe(true)

      // What is planned: what waits is given on its own day, all else comes after today.
      const ahead = moves.filter(({ on }) => on > today)
      const since = loan.since !== null && loan.since > today ? loan.since : null
      const firstOn = since ?? nextOn(loan.paymentDay, today)
      const planned = (id: string, { on, change }: PlainMove): Item =>
        item({
          ...{ id, seriesId: id, entryKind: "move", label: "move", categoryId: null },
          ...{ amount: Math.abs(change), startsOn: on, rule: { repeats: "once" } },
          ...(change > 0
            ? { accountId: "bank", toAccountId: "loan" }
            : { accountId: "loan", toAccountId: "savings" }),
        })
      const day = one.waits && addDays(today, -one.waits.ago)
      const waits =
        one.waits && day && day > checked ? { on: day, change: -one.waits.amount } : null
      const states: ItemState[] = [
        {
          item: item({
            ...{ id: "pays-loan", seriesId: "loan", entryKind: "move", label: "loan" },
            ...{ accountId: "bank", toAccountId: "loan", amount: one.payment, startsOn: firstOn },
            rule: { repeats: "month", every: 1, day: loan.paymentDay },
          }),
          settlements: [],
        },
        ...ahead.map((move, index) => ({
          ...{ item: planned(`ahead ${String(index)}`, move), settlements: [] },
        })),
        ...(waits === null
          ? []
          : [
              {
                item: planned("waits", waits),
                settlements: [
                  ...[{ itemId: "waits", date: waits.on, result: "reopened" } as const].map(
                    (is) => ({
                      ...{ ...is, transactionId: null },
                    }),
                  ),
                ],
              },
            ]),
      ]
      const known = past.map(entryOf)
      const facts = snapshot({
        today,
        accounts: [
          ...[holds(bank, 90_000_00, today), holds(savings, 0, today)],
          {
            account,
            check: about,
            entries: known,
            balance: 0 - plain(past)(today).owed,
            closed: false,
          },
        ],
        items: states,
      })
      const given = [...past, ...(waits === null ? [] : [waits])].toSorted(inTime)
      const afterToday = plain(given)(today).owed
      expect(loansAfterToday(facts).get("loan")?.owed, "after today").toBe(afterToday)

      const payments = Array.from({ length: 36 }, (_, index) => ({
        ...{ on: addMonths(firstOn, index, loan.paymentDay), change: one.payment, isPlanned: true },
      }))
      // On one day a loan grows first. Then its payment comes, and then what else is paid to it.
      const rank = ({ change }: PlainMove, isPayment: boolean) =>
        change < 0 ? 0 : isPayment ? 1 : 2
      const all = [
        ...ahead.map((move) => ({ ...move, isPlanned: true, rank: rank(move, false) })),
        ...payments.map((move) => ({ ...move, rank: rank(move, true) })),
      ].toSorted((a, b) => (a.on === b.on ? a.rank - b.rank : a.on < b.on ? -1 : 1))
      const then = plain([...given, ...all])
      const last = addMonths(firstOn, 35, loan.paymentDay)
      const owes = plannedUntil(facts, last).filter(({ on }) => on > today)
      const byDay = (on: DateKey) =>
        owes
          .filter((move) => move.on === on)
          .reduce(
            (sum, { item, amount }) => sum + (item.toAccountId === "loan" ? amount : -amount),
            0,
          )
      for (const on of new Set(all.map(({ on }) => on))) {
        const moved = then(on).moved.reduce((sum, some) => sum + some, 0)
        expect(byDay(on), `planned on ${on}`).toBe(moved)
      }

      // When it is gone, and what it costs until then.
      const state = debtOf(facts).states[0]
      const lastGiven = all.findLast(({ change }) => change < 0)?.on ?? today
      const goneOn = [...new Set(all.map(({ on }) => on))].find(
        (on) => on >= lastGiven && then(on).owed <= 0,
      )
      const isOwed = afterToday > 0 || all.some(({ change }) => change < 0)
      if (state !== undefined && isOwed && goneOn !== undefined) {
        const said = payoff(state)
        if (said.ends === "on") {
          const paid = all.filter(({ on }) => on <= goneOn)
          const before = plain([...given, ...paid])
          expect(said.interest, "what it costs until then").toBe(
            before(goneOn).interest - before(today).interest,
          )
          count("gone")
        }
      }

      const gaps = [...loan.earlier, { ...loan, until: null }].flatMap(
        ({ since }, index, every) => {
          const until = every[index - 1]?.until
          return since !== null && until && since > addMonths(until, 1) ? [{ since, until }] : []
        },
      )
      const isIn = ({ on }: PlainMove) => gaps.some(({ since, until }) => on > until && on < since)
      count("a gap", gaps.length > 0)
      count(
        "borrowed in a gap",
        moves.some((move) => move.change < 0 && isIn(move)),
      )
      count(
        "paid in a gap",
        moves.some((move) => move.change > 0 && isIn(move)),
      )
      count(
        "two on one day",
        moves.some((move, at) => isIn(move) && move.on === moves[at - 1]?.on),
      )
      count("asked in a gap", isIn({ on: today, change: 0 }))
      count("planned in a gap", ahead.some(isIn))
      const isPaidForNothing = (move: PlainMove) =>
        move.change > 0 && isIn(move) && then(addDays(move.on, -1)).owed <= 0
      const first = ahead.findIndex(isPaidForNothing)
      count(
        "borrowed after a payment that found nothing to pay",
        first >= 0 && ahead.slice(first).some((move) => move.change < 0 && isIn(move)),
      )
      count("waits since a day in a gap", waits !== null && isIn(waits))
      count("no rate", loan.rateBps === null)
    }),
    { numRuns: Math.ceil(cases / 4) },
  )
  const often = ["a gap", "borrowed in a gap", "paid in a gap", "two on one day", "asked in a gap"]
  const all = [
    ...often,
    "borrowed after a payment that found nothing to pay",
    "planned in a gap",
    "waits since a day in a gap",
    "no rate",
    "gone",
  ]
  expect(all.filter((what) => !seen.has(what))).toEqual([])
})
