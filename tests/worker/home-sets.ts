import * as fc from "fast-check"
import type { Account, StoredAccount } from "../../src/modules/money/domain"
import {
  type ItemState,
  type MoneySnapshot,
  occurrences,
  startSettings,
  type StoredItem,
  type StoredSettlement,
} from "../../src/modules/timeline/domain"
import { addDays, addMonths, startOf } from "../../src/shared/date"
import {
  accountRow,
  checkRow,
  entryRow,
  itemRow,
  settlementRow,
  startTypes,
} from "../fixtures/lists"
import { snapshotOf, today } from "../fixtures/timeline"
import type { Start } from "../memory/world"
import { billSets } from "./bill-sets"

/*
 * Random households: a bank with a card and all its bills, checks and entries of half a year, cash,
 * a salary, a rent and something that the card pays each month.
 */

const zone = "Asia/Kolkata"
const day = fc.integer({ min: 1, max: 28 })
const amount = fc.integer({ min: 100_00, max: 90_000_00 })
/** What became of the past dates of an item. The rest is open. */
const past = fc.array(fc.constantFrom("paid", "paid", "paid", "skipped", "reopened", null), {
  minLength: 8,
  maxLength: 8,
})
const drawn = fc.record({
  held: fc.integer({ min: 0, max: 30_00_000_00 }),
  cash: amount,
  salary: fc.option(fc.record({ day, amount, past }), { freq: 5, nil: null }),
  rent: fc.record({ day, amount, past }),
  films: fc.record({ day, amount: fc.integer({ min: 99_00, max: 2_000_00 }), past }),
})
type Draw = typeof drawn extends fc.Arbitrary<infer T> ? T : never

const asKnown = (row: StoredAccount): Account => {
  const type = startTypes.find(({ id }) => id === row.typeId)
  if (type === undefined) throw new Error("an account of no type")
  const { id, name, counts, statementDay, dueDay, paidFromId } = row
  const card =
    statementDay === null || dueDay === null || paidFromId === null
      ? null
      : { statementDay, dueDay, paidFromId }
  const { behaviour, cash } = type
  return { id, name, holder: "me", behaviour, cash, counts, card, loan: null }
}

/** One household: what is stored of it, and the facts that its whole history gives. */
export interface HomeSet {
  start: Start
  expected: MoneySnapshot
}

function setOf(draw: Draw, bills: Awaited<ReturnType<typeof billSets>>[number]): HomeSet {
  const [bankId = "", cardId = ""] = bills.accounts.map(({ id }) => id)
  const cash = accountRow("Cash", { typeId: startTypes.find((type) => type.cash)?.id ?? null })
  const accounts = [...bills.accounts, cash]
  const checks = [
    ...bills.checks.map((check) =>
      check.accountId === bankId ? { ...check, amount: draw.held } : check,
    ),
    checkRow("Cash", draw.cash),
  ]

  const repeating = [
    { name: "Rent", accountId: bankId, ...draw.rent },
    { name: "Films", accountId: cardId, ...draw.films },
    ...(draw.salary === null
      ? []
      : [{ name: "Salary", accountId: bankId, isIn: true, ...draw.salary }]),
  ].map(({ name, accountId, day, amount, past: results, ...one }) => {
    const isIn = "isIn" in one
    const item: StoredItem = itemRow(name, {
      ...{ accountId, amount, startsOn: addMonths(today, -6, day), isMainIncome: isIn },
      ...{ entryKind: isIn ? "in" : "out", label: isIn ? "income" : "bill" },
      rule: { repeats: "month", every: 1, day },
    })
    const dates = occurrences(item, item.startsOn, today)
    const settled = dates.flatMap((date, index): StoredSettlement[] => {
      const result = results[index] ?? null
      return result === null ? [] : [settlementRow(name, date, { result })]
    })
    const entries = settled.flatMap(({ date, transactionId: id }) =>
      id === null
        ? []
        : [entryRow(name, { id, accountId, amount, date, itemId: item.id, kind: item.entryKind })],
    )
    return { item, settled, entries }
  })

  const transactions = [...bills.entries, ...repeating.flatMap(({ entries }) => entries)]
  const items = repeating.map(({ item, settled }): ItemState => ({
    item: { ...item, goalId: null },
    settlements: settled,
  }))
  return {
    start: {
      ...{ accountTypes: startTypes, accounts, balanceChecks: checks, transactions },
      cardStatements: bills.statements,
      items: repeating.map(({ item }) => item),
      settlements: repeating.flatMap(({ settled }) => settled),
    },
    expected: snapshotOf(
      {
        ...{ checks, items, settings: startSettings, statements: bills.statements },
        accounts: accounts.map(asKnown),
        entries: transactions.map((row) => ({ ...row, goalId: null })),
      },
      (date) => startOf(addDays(date, 1), zone),
    ),
  }
}

export const homeSets = async (count: number, seed: number): Promise<HomeSet[]> => {
  const [draws, bills] = await Promise.all([
    fc.sample(drawn, { numRuns: count, seed }),
    billSets(count, seed),
  ])
  return draws.flatMap((draw, index) => {
    const own = bills[index]
    return own === undefined ? [] : [setOf(draw, own)]
  })
}
