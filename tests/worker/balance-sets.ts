import * as fc from "fast-check"
import {
  type Account,
  type BalanceCheck,
  balanceOf,
  type Entry,
  latestCheck,
  type StoredAccount,
  type StoredCheck,
  type StoredEntry,
  type StoredStatement,
} from "../../src/modules/money/domain"
import type { StoredItem } from "../../src/modules/timeline/domain"
import { addDays, addMonths, type DateKey } from "../../src/shared/date"
import {
  accountRow,
  billRow,
  cardRow,
  checkRow,
  entryRow,
  itemRow,
  personRow,
  typeOf,
} from "../fixtures/lists"

/*
 * Random accounts, checks and entries, each set with accounts of its own so that hundreds of them
 * are in one database. Days, times and flags come from small ranges, so that they often meet.
 */

export const today = "2026-12-25"

const paise = fc.integer({ min: 1, max: 9_000_000_00 })
/** Mostly within a week, so that checks and entries share days. Some are after today. */
const day = fc
  .oneof(
    { weight: 4, arbitrary: fc.integer({ min: -5, max: 1 }) },
    fc.integer({ min: -110, max: 3 }),
  )
  .map((by) => addDays(today, by))
/** The statement of a card is on one of the days that every month has. */
const statementDay = fc
  .record({ back: fc.nat(3), day: fc.integer({ min: 1, max: 28 }) })
  .map(({ back, day: on }) => addMonths("2026-12-01", -back, on))
  .filter((date) => date <= today)
/** In the same small range as the moments of the checks, below. */
const moment = fc.nat(12)

const own = ["bank", "second", "card", "loan", "other loan", "person"] as const
type Own = (typeof own)[number]

const oneCheck = fc.record({
  about: fc.constantFrom(...own),
  amount: fc.integer({ min: -9_000_000_00, max: 9_000_000_00 }),
  date: day.filter((date) => date <= today),
  /** Counts for a card only. Then it is about this day. */
  statement: fc.option(statementDay, { nil: null }),
})
const oneEntry = fc.record({
  kind: fc.constantFrom("out", "in", "back", "move"),
  sides: fc.shuffledSubarray([...own], { minLength: 2, maxLength: 2 }),
  amount: paise,
  date: day,
  enteredAt: moment,
  beforeCheck: fc.boolean(),
  toBeforeCheck: fc.boolean(),
  nextBill: fc.boolean(),
})
const terms = fc.record({
  rateBps: fc.option(fc.integer({ min: 0, max: 4000 }), { nil: null }),
  paymentDay: fc.integer({ min: 1, max: 28 }),
})
const oneSet = fc.record({
  checks: fc.array(oneCheck, { maxLength: 6, size: "max" }),
  entries: fc.array(oneEntry, { maxLength: 24, size: "max" }),
  loan: terms,
  /** What the loan cost before, and when each of these ended. */
  earlier: fc.array(fc.record({ terms, days: fc.integer({ min: 5, max: 70 }) }), { maxLength: 2 }),
})
type Draw = typeof oneSet extends fc.Arbitrary<infer T> ? T : never

export interface BalanceSet {
  accounts: StoredAccount[]
  checks: StoredCheck[]
  bills: StoredStatement[]
  entries: StoredEntry[]
  items: StoredItem[]
  /** By account, as the rules of money work it out from everything there is. */
  expected: Record<string, number>
}

/** The terms of the loan, one after the other up to today, and the payments that hold them. */
function loanOf(draw: Draw) {
  let since = addDays(today, -100)
  const past = draw.earlier.map(({ terms: old, days }) => {
    const one = { ...old, since, until: addDays(since, days) }
    since = addDays(one.until, 1)
    return one
  })
  const now = { ...draw.loan, since }
  const payment = (one: typeof now & { until?: DateKey }) =>
    itemRow("Loan", {
      entryKind: "move",
      label: "loan",
      rule: { repeats: "month", every: 1, day: one.paymentDay },
      rateBps: one.rateBps,
      startsOn: one.since,
      endsOn: one.until ?? null,
    })
  return { loan: { ...now, earlier: past }, payments: [...past, now].map(payment) }
}

function setOf(draw: Draw, index: number): BalanceSet {
  /** Up to a hundred rows of each table in one set. */
  const idOf = (order: number) =>
    `00000000-0000-4000-8000-${String(index * 100 + order).padStart(12, "0")}`
  const at = (one: Own) => idOf(own.indexOf(one))
  const nameOf = (one: Own) => `${one} ${String(index)}`
  const { loan, payments } = loanOf(draw)
  const loans: readonly Own[] = ["loan", "other loan"]
  const items = loans
    .flatMap((one) => payments.map((row) => ({ ...row, toAccountId: at(one) })))
    .map((row, order) => ({ ...row, id: idOf(order), accountId: at("bank") }))
  const accounts = [
    accountRow(nameOf("bank")),
    accountRow(nameOf("second"), { typeId: typeOf("Savings").id }),
    cardRow(nameOf("card"), { paidFromId: at("bank") }),
    accountRow(nameOf("loan"), { typeId: typeOf("Loan").id }),
    accountRow(nameOf("other loan"), { typeId: typeOf("Loan").id }),
    personRow(nameOf("person")),
  ].map((row, order) => ({ ...row, id: idOf(order) }))
  const known = { holder: "me", behaviour: "spend", cash: false, counts: true } as const
  const asKnown = (one: Own): Account => {
    const named = { id: at(one), name: nameOf(one) }
    if (one === "person") return { ...named, holder: "person" }
    return { ...named, ...known, card: null, loan: loans.includes(one) ? loan : null }
  }

  // Nobody has an account that was never checked.
  const first = own.map((about) => ({
    about,
    amount: 0,
    date: addDays(today, -90),
    statement: null,
  }))
  const checks = [...first, ...draw.checks].map(({ about, amount, date, statement }, order) =>
    checkRow(nameOf(about), amount, {
      id: idOf(order),
      accountId: at(about),
      date: about === "card" ? (statement ?? date) : date,
      ofStatement: about === "card" && statement !== null,
      // Each at a moment of its own, and with entries before, after and at the same one.
      checkedAt: order,
    }),
  )
  const entries = draw.entries.map(({ kind, sides, ...rest }, order) => {
    const [from = "bank", to = "second"] = sides
    return entryRow("Any", {
      ...rest,
      id: idOf(order),
      kind,
      accountId: at(from),
      toAccountId: kind === "move" ? at(to) : null,
    })
  })

  // The app assumes nothing for the only bill that was due, so that the entries say it all.
  const bills = [
    billRow(nameOf("card"), {
      ...{ id: idOf(0), accountId: at("card"), reopened: true, confirmed: false },
      ...{ statementDate: "2026-11-20", dueDate: "2026-12-08" },
    }),
  ]
  const all = entries.map((row): Entry => ({ ...row, goalId: null }))
  const expected = own.map((one) => {
    const last = latestCheck(checks.filter(({ accountId }) => accountId === at(one)))
    if (last === null) throw new Error("an account without a check")
    return [at(one), balanceOf(asKnown(one), last satisfies BalanceCheck, all, today)] as const
  })
  return { accounts, checks, bills, entries, items, expected: Object.fromEntries(expected) }
}

export const balanceSets = async (count: number, seed: number): Promise<BalanceSet[]> =>
  (await fc.sample(oneSet, { numRuns: count, seed })).map(setOf)
