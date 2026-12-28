import * as fc from "fast-check"
import type { StoredEntry } from "../../src/modules/money/domain"
import type { StoredItem, StoredSettlement } from "../../src/modules/timeline/domain"
import { addDays, addMonths, type DateKey } from "../../src/shared/date"
import {
  accountRow,
  billRow,
  cardRow,
  categoryOf,
  categoryRow,
  checkRow,
  entryRow,
  itemRow,
  personRow,
  startCategories,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { settingsRow } from "../fixtures/settings"
import type { Household } from "./plain-months"

/*
 * Random households with eight months behind them: accounts that start at any time, one that was
 * closed, checks in the middle of a month, refunds as large as anything else, a salary that comes
 * early or late, and a month that starts on any day.
 */

const today = "2026-12-25"
const own = ["bank", "old wallet", "savings", "card", "loan", "other loan", "friend"] as const
type Own = (typeof own)[number]

/** Often within a few days of each other, so that checks and entries meet. Some are to come. */
const day = fc
  .oneof(
    { weight: 2, arbitrary: fc.integer({ min: -6, max: 2 }) },
    { weight: 2, arbitrary: fc.integer({ min: -60, max: -50 }) },
    fc.integer({ min: -240, max: 0 }),
  )
  .map((by) => addDays(today, by))
const past = day.filter((date) => date <= today)
const paise = fc.oneof(
  fc.integer({ min: 1, max: 999 }),
  fc.integer({ min: 100_00, max: 90_000_00 }),
)
const moment = fc.nat(12)
const dayOfMonth = fc.integer({ min: 1, max: 28 })

const oneCheck = fc.record({
  about: fc.constantFrom(...own),
  amount: fc.integer({ min: -90_000_00, max: 90_000_00 }),
  date: past,
  isStatement: fc.boolean(),
})
const categories = ["Food", "lunch", "tea", "Travel", null] as const
const oneEntry = fc.record({
  kind: fc.constantFrom("out", "out", "out", "back", "move", "move", "in"),
  sides: fc.shuffledSubarray([...own], { minLength: 2, maxLength: 2 }),
  category: fc.constantFrom(...categories),
  isBill: fc.boolean(),
  amount: paise,
  date: day,
  enteredAt: moment,
  beforeCheck: fc.boolean(),
  toBeforeCheck: fc.boolean(),
  nextBill: fc.boolean(),
})
const terms = fc.record({
  rateBps: fc.option(fc.integer({ min: 0, max: 4000 }), { nil: null }),
  paymentDay: dayOfMonth,
})
const oneHome = fc.record({
  /** The first check of each account, some of them in the middle of the last months. */
  first: fc.array(
    fc.record({ date: past, amount: fc.integer({ min: -9_000_00, max: 9_000_00 }) }),
    {
      minLength: own.length,
      maxLength: own.length,
    },
  ),
  checks: fc.array(oneCheck, { maxLength: 9, size: "max" }),
  entries: fc.array(oneEntry, { maxLength: 40, size: "max" }),
  loan: terms,
  earlier: fc.array(fc.record({ terms, days: fc.integer({ min: 5, max: 90 }) }), { maxLength: 2 }),
  salary: fc.option(
    fc.record({
      day: dayOfMonth,
      amount: paise,
      /** How many days after it was due it came, for each of the last months. */
      came: fc.array(fc.option(fc.integer({ min: -4, max: 4 }), { nil: null, freq: 6 }), {
        minLength: 9,
        maxLength: 9,
      }),
    }),
    { nil: null, freq: 4 },
  ),
  monthStart: fc.option(dayOfMonth, { nil: null }),
  since: fc.option(past, { nil: null, freq: 6 }),
})
type Draw = typeof oneHome extends fc.Arbitrary<infer T> ? T : never

const idAt = (kind: number, order: number) =>
  `00000000-0000-4000-8000-${String(kind * 1000 + order).padStart(12, "0")}`
const at = (one: Own) => idAt(1, own.indexOf(one))
const lunch = categoryRow("lunch", { parentId: categoryOf("Food").id })
const tea = categoryRow("tea", { parentId: categoryOf("Food").id })
const categoryId = (name: (typeof categories)[number]) =>
  name === null ? null : name === "lunch" ? lunch.id : name === "tea" ? tea.id : categoryOf(name).id

function loanItems(draw: Draw): StoredItem[] {
  let since = addDays(today, -260)
  const payments = [
    ...draw.earlier.map(({ terms: old, days }) => {
      const one = { ...old, since, until: addDays(since, days) }
      since = addDays(one.until, 1)
      return one
    }),
    { ...draw.loan, since: since, until: null },
  ]
  return (["loan", "other loan"] as const).flatMap((one, loan) =>
    payments.map((payment, order) =>
      itemRow(one, {
        ...{ id: idAt(2, loan * 10 + order), accountId: at("bank"), toAccountId: at(one) },
        ...{ entryKind: "move", label: "loan", rateBps: payment.rateBps },
        rule: { repeats: "month", every: 1, day: payment.paymentDay },
        ...{ startsOn: payment.since, endsOn: payment.until },
      }),
    ),
  )
}

function salaryOf({ salary }: Draw) {
  if (salary === null) return { items: [], settlements: [], entries: [] }
  const startsOn = addMonths(today, -8, salary.day)
  const item = itemRow("salary", {
    ...{ id: idAt(2, 100), accountId: at("bank"), entryKind: "in", label: "income", startsOn },
    ...{ isMainIncome: true, rule: { repeats: "month", every: 1, day: salary.day } },
  })
  const paid = salary.came.flatMap((late, month) => {
    const due = addMonths(startsOn, month)
    return late === null || addDays(due, late) > today
      ? []
      : [{ due, date: addDays(due, late), id: idAt(3, 500 + month) }]
  })
  return {
    items: [item],
    settlements: paid.map(({ due, id }, order): StoredSettlement => ({
      ...{ id: idAt(4, order), version: 1, updatedAt: 0, itemId: item.id, date: due },
      ...{ result: "paid", transactionId: id, pastSettled: false },
    })),
    entries: paid.map(({ date, id }): StoredEntry =>
      entryRow("salary", {
        ...{ id, date, kind: "in", accountId: at("bank"), amount: salary.amount },
        itemId: item.id,
      }),
    ),
  }
}

function homeOf(draw: Draw): Household {
  const accounts = [
    accountRow("bank"),
    accountRow("old wallet", { typeId: typeOf("Wallet").id, closedAt: 1 }),
    accountRow("savings", { typeId: typeOf("Savings").id }),
    cardRow("card", { paidFromId: at("bank") }),
    accountRow("loan", { typeId: typeOf("Loan").id }),
    accountRow("other loan", { typeId: typeOf("Loan").id }),
    personRow("friend"),
  ].map((row, position) => ({ ...row, id: idAt(1, position), position }))

  const looks = [
    ...draw.first.map((check, index) => ({
      ...check,
      ...{ about: own[index] ?? "bank", isStatement: false },
    })),
    ...draw.checks,
  ]
  const checks = looks.map(({ about, amount, date, isStatement }, order) =>
    checkRow(about, amount, {
      ...{ id: idAt(5, order), accountId: at(about), date, checkedAt: order },
      ofStatement: about === "card" && isStatement,
    }),
  )
  const bill = itemRow("bill", { id: idAt(2, 200), accountId: at("bank") })
  const typed = draw.entries.map(({ kind, sides, category, isBill, ...rest }, order) => {
    const [from = "bank", to = "savings"] = sides
    return entryRow("any", {
      ...{ ...rest, id: idAt(3, order), kind, accountId: at(from) },
      toAccountId: kind === "move" ? at(to) : null,
      // What was lent for lunch is about food as well, and is not spent.
      categoryId:
        kind === "out" || kind === "back" || (kind === "move" && to === "friend")
          ? categoryId(category)
          : null,
      itemId: isBill && kind === "out" ? bill.id : null,
    })
  })
  const salary = salaryOf(draw)
  return {
    today,
    monthStarts: draw.monthStart ?? draw.salary?.day ?? 1,
    rows: {
      settings: [settingsRow({ trackingSince: draw.since })],
      ...{ accountTypes: startTypes, accounts, balanceChecks: checks },
      categories: [...startCategories, lunch, tea],
      items: [bill, ...loanItems(draw), ...salary.items],
      settlements: salary.settlements,
      transactions: [...typed, ...salary.entries],
      // The app assumes nothing for the only bill that was due, so that the entries say it all.
      cardStatements: [
        billRow("card", {
          ...{ accountId: at("card"), reopened: true, confirmed: false },
          ...{ statementDate: "2026-11-20", dueDate: "2026-12-08" },
        }),
      ],
    },
  }
}

export interface MonthSet {
  home: Household
  monthStart: number | "payday"
  /** A day in one of the last months, to look at as well. */
  lookAt: DateKey
}

export const monthSets = async (count: number, seed: number): Promise<MonthSet[]> =>
  (await fc.sample(fc.record({ draw: oneHome, lookAt: past }), { numRuns: count, seed })).map(
    ({ draw, lookAt }) => ({
      ...{ home: homeOf(draw), lookAt },
      monthStart: draw.monthStart ?? "payday",
    }),
  )
