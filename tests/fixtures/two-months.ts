import type { StoredAccount, StoredEntry } from "../../src/modules/money/domain"
import { addDays, type DateKey } from "../../src/shared/date"
import type { Start } from "../memory/world"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  goalRow,
  entryRow,
  idOf,
  itemRow,
  personRow,
  startCategories,
  startTypes,
  typeOf,
} from "./lists"

/*
 * Meena's money since 1 October 2026, close to the prototype: nine accounts, a salary on the last
 * day of the month, and something bought on most days up to Christmas Day.
 */

export const trackedSince: DateKey = "2026-10-01"
const today: DateKey = "2026-12-25"

const own = (name: string, type: string, change: Partial<StoredAccount> = {}) =>
  accountRow(name, { typeId: typeOf(type).id, ...change })

const accounts = [
  own("Main bank", "Bank account", { colour: "blue" }),
  own("Home account", "Bank account", { colour: "teal" }),
  cardRow("Everyday card", { statementDay: 26, dueDay: 15, limit: 1_00_000_00 }),
  cardRow("Online card", { colour: "violet", statementDay: 12, dueDay: 2, limit: 50_000_00 }),
  own("Cash", "Cash", { colour: "steel" }),
  own("Travel wallet", "Wallet", { colour: "clay" }),
  own("Savings", "Savings", { colour: "indigo" }),
  own("Bike loan", "Loan", { colour: "plum" }),
  own("Old card balance", "Loan", { colour: "clay" }),
  personRow("Ravi"),
].map((account, position) => ({ ...account, position }))

const checks = [
  checkRow("Main bank", 46_000_00, { date: trackedSince }),
  checkRow("Home account", 82_000_00, { date: trackedSince }),
  checkRow("Everyday card", 0, { date: trackedSince }),
  checkRow("Online card", 0, { date: trackedSince }),
  checkRow("Cash", 6_000_00, { date: trackedSince }),
  checkRow("Travel wallet", 1_000_00, { date: trackedSince }),
  // Counted for the first time in the middle of the six months.
  checkRow("Savings", 44_500_00, { date: "2026-11-12" }),
  checkRow("Bike loan", -2_10_000_00, { date: trackedSince }),
  checkRow("Old card balance", -64_000_00, { date: trackedSince }),
  checkRow("Ravi", 800_00, { date: trackedSince }),
]

const ahead = (name: string, category: string, day: number, rupees: number, account: string) =>
  itemRow(name, {
    ...{ categoryId: categoryOf(category).id, amount: rupees * 100, accountId: idOf(account) },
    ...{
      rule: { repeats: "month", every: 1, day },
      startsOn: `2027-01-0${String(day)}` as DateKey,
    },
  })
const items = [
  ahead("Rent", "House", 1, 22_000, "Home account"),
  ahead("Electricity", "Bills", 9, 2_180, "Home account"),
  { ...ahead("Music", "Subscriptions", 7, 119, "Online card"), label: "subscription" as const },
  itemRow("Salary", {
    ...{ entryKind: "in", label: "income", amount: 85_000_00, isMainIncome: true },
    ...{ categoryId: categoryOf("Salary").id, startsOn: "2026-12-31" },
    rule: { repeats: "month", every: 1, day: 31 },
  }),
  ...[
    { name: "Bike payment", to: "Bike loan", rupees: 14_200 },
    { name: "Card payment", to: "Old card balance", rupees: 4_000 },
  ].map(({ name, to, rupees }) =>
    itemRow(name, {
      ...{ entryKind: "move", label: "loan", toAccountId: idOf(to), amount: rupees * 100 },
      ...{ startsOn: "2027-01-05", rateBps: 1_400 },
    }),
  ),
]

/** Paid by a bill of the item with this name. */
const settled = (name: string, date: DateKey, rupees: number, category: string, account: string) =>
  entryRow(`${name} of ${date}`, {
    ...{ date, note: name, amount: rupees * 100, itemId: idOf(name) },
    ...{ categoryId: categoryOf(category).id, accountId: idOf(account) },
  })
const monthly = (first: DateKey, electricity: number): StoredEntry[] => [
  settled("Rent", addDays(first, 1), 22_000, "House", "Home account"),
  settled("Electricity", addDays(first, 11), electricity, "Bills", "Home account"),
  settled("Music", addDays(first, 7), 119, "Subscriptions", "Online card"),
  {
    ...settled("Salary", first, 85_000, "Salary", "Main bank"),
    kind: "in",
  },
]

const usual = [
  { note: "Vegetables", category: "Groceries", account: "Everyday card" },
  { note: "Lunch", category: "Food", account: "Everyday card" },
  { note: "Auto", category: "Travel", account: "Travel wallet" },
  { note: "Shirt", category: "Shopping", account: "Online card" },
  { note: "Film", category: "Fun", account: "Main bank" },
  { note: "Tea", category: "Food", account: "Cash" },
]
/** Rupees of each day, oldest first. Zero is a day without any. */
const everyday = [
  ...[0, 820, 760, 240, 0, 2_060, 980, 640, 590, 310, 730, 0, 260, 410, 180, 700, 820, 350],
  ...[640, 0, 420, 590, 150, 730, 480, 330, 0, 610, 540, 0, 1_520, 660, 640, 230, 2_560, 1_690],
  ...[650, 620, 980, 0, 720, 410, 790, 180, 520, 930, 290, 480, 200, 730, 550, 90, 640, 760, 260],
]
const bought = everyday.flatMap((rupees, at): StoredEntry[] => {
  const date = addDays(today, at - everyday.length + 1)
  const about = usual[at % usual.length]
  if (rupees === 0 || about === undefined) return []
  const { note, category, account } = about
  const one = (name: string, part: number, enteredAt: number) =>
    entryRow(`${name} of ${date}`, {
      ...{ date, note: name, amount: part * 100, enteredAt },
      ...{ categoryId: categoryOf(category).id, accountId: idOf(account) },
    })
  // Today has two.
  return date === today ? [one(note, 140, 1), one("Coffee", 120, 2)] : [one(note, rupees, 1)]
})

/** What all of the savings are for. */
export const savedFor = [
  goalRow("Emergency fund", { target: 1_00_000_00, monthly: 4_000_00, opening: 38_000_00 }),
  goalRow("Goa trip", { target: 20_000_00, monthly: 2_500_00, opening: 6_500_00, position: 1 }),
]

export const twoMonths = {
  accountTypes: startTypes,
  categories: startCategories,
  accounts,
  balanceChecks: checks,
  items,
  transactions: [...monthly("2026-10-31", 2_180), ...monthly("2026-11-30", 2_340), ...bought],
} satisfies Start
