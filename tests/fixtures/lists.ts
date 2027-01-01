import {
  type AccountType,
  type Category,
  nameKey,
  startLists,
  type StoredAccount,
  type StoredCheck,
  type StoredEntry,
  type StoredGoal,
  type StoredStatement,
} from "../../src/modules/money/domain"
import type {
  ItemInput,
  StoredItem,
  StoredSettlement,
  StoredUse,
} from "../../src/modules/timeline/domain"
import type { DateKey } from "../../src/shared/date"

/* Rows of the lists that a person owns, as the database holds them. */

const start = startLists()
const stored = <Row extends { version: number }>(row: Row): Row => ({ ...row, version: 1 })
export const startTypes = start.types.map(stored)
export const startCategories = start.categories.map(stored)

function named<Row extends { name: string }>(all: readonly Row[], name: string): Row {
  const found = all.find((one) => one.name === name)
  if (found === undefined) throw new Error(`the lists do not start with ${name}`)
  return found
}
export const typeOf = (name: string): AccountType => named(startTypes, name)
export const categoryOf = (name: string): Category => named(startCategories, name)

/** One id for each name, the same in every test. */
export const idOf = (name: string): string => {
  let hash = 7
  for (const letter of name) hash = (hash * 31 + (letter.codePointAt(0) ?? 0)) % 0xffffffff
  return `00000000-0000-4000-8000-${hash.toString(16).padStart(12, "0")}`
}

const row = (name: string) => ({
  id: idOf(name),
  version: 1,
  updatedAt: 0,
  name,
  nameKey: nameKey(name),
  position: 0,
})

const behaviourIn = (typeId: string | null) =>
  startTypes.find(({ id }) => id === typeId)?.behaviour ?? null

/** A bank account, unless told otherwise. */
export const accountRow = (
  name: string,
  { typeId = typeOf("Bank account").id, ...change }: Partial<StoredAccount> = {},
): StoredAccount => ({
  ...row(name),
  holder: "me",
  typeId,
  behaviour: behaviourIn(typeId),
  colour: "ink",
  counts: true,
  closedAt: null,
  statementDay: null,
  dueDay: null,
  limit: null,
  paidFromId: null,
  ...change,
})

/** Its bill of the 20th is due on the 8th, and the main bank pays it. */
export const cardRow = (name: string, change: Partial<StoredAccount> = {}): StoredAccount =>
  accountRow(name, {
    typeId: typeOf("Credit card").id,
    statementDay: 20,
    dueDay: 8,
    paidFromId: idOf("Main bank"),
    ...change,
  })

export const personRow = (name: string): StoredAccount =>
  accountRow(name, { holder: "person", typeId: null })

/** What the account had on 20 December 2026, or owed when below zero. */
export const checkRow = (
  name: string,
  amount: number,
  change: Partial<StoredCheck> = {},
): StoredCheck => ({
  id: idOf(`${name} ${change.date ?? ""}`),
  version: 1,
  updatedAt: 0,
  accountId: idOf(name),
  amount,
  date: "2026-12-20",
  checkedAt: 0,
  gap: 0,
  ofStatement: false,
  ...change,
})

/** An expense category of your own, unless told otherwise. */
export const categoryRow = (name: string, change: Partial<Category> = {}): Category => ({
  ...row(name),
  kind: "out",
  parentId: null,
  icon: change.parentId == null ? "food" : null,
  hidden: false,
  budget: null,
  starter: null,
  ...change,
})

/** A bill of ₹500 from the main bank on the 5th of each month, unless told otherwise. */
export const itemRow = (name: string, change: Partial<StoredItem> = {}): StoredItem => ({
  id: idOf(name),
  version: 1,
  updatedAt: 0,
  // A payment of a loan belongs to its loan.
  seriesId: (change.label === "loan" && change.toAccountId) || idOf(name),
  entryKind: "out",
  label: "bill",
  accountId: idOf("Main bank"),
  toAccountId: null,
  name,
  amount: 500_00,
  categoryId: null,
  goalId: null,
  since: null,
  until: null,
  rule: { repeats: "month", every: 1, day: 5 },
  startsOn: "2026-10-05",
  endsOn: null,
  isMainIncome: false,
  trialEnds: null,
  tracksUse: false,
  cancelUrl: null,
  rateBps: null,
  status: "active",
  clientId: null,
  ...change,
})

/** A date of an item that was paid, unless told otherwise, by the entry that is named after both. */
export const settlementRow = (
  name: string,
  date: DateKey,
  { result = "paid", ...change }: Partial<StoredSettlement> = {},
): StoredSettlement => ({
  id: idOf(`${name} of ${date}`),
  version: 1,
  updatedAt: 0,
  itemId: idOf(name),
  date,
  result,
  transactionId: result === "paid" ? idOf(`${name} paid ${date}`) : null,
  pastSettled: false,
  ...change,
})

export const useRow = (name: string, weekOf: DateKey, count: number): StoredUse => ({
  id: idOf(`${name} used ${weekOf}`),
  version: 1,
  updatedAt: 0,
  itemId: idOf(name),
  weekOf,
  count,
})

/** ₹3,000 on a card, billed on 20 December and due on 8 January, unless told otherwise. */
export const billRow = (name: string, change: Partial<StoredStatement> = {}): StoredStatement => ({
  id: idOf(`${name} billed ${change.statementDate ?? ""}`),
  version: 1,
  updatedAt: 0,
  accountId: idOf(name),
  statementDate: "2026-12-20",
  dueDate: "2027-01-08",
  endsOn: null,
  paidFromId: null,
  amount: 3_000_00,
  confirmed: true,
  reopened: false,
  transactionId: null,
  ...change,
})

/** A goal of ₹50,000 with nothing in it, unless told otherwise. */
export const goalRow = (name: string, change: Partial<StoredGoal> = {}): StoredGoal => ({
  ...row(name),
  target: 50_000_00,
  monthly: null,
  opening: 0,
  status: "active",
  ...change,
})

/** An expense of ₹200 from the main bank on 21 December 2026, unless told otherwise. */
export const entryRow = (name: string, change: Partial<StoredEntry> = {}): StoredEntry => ({
  id: idOf(name),
  version: 1,
  updatedAt: 0,
  kind: "out",
  accountId: idOf("Main bank"),
  toAccountId: null,
  amount: 200_00,
  date: "2026-12-21",
  enteredAt: 1,
  note: "",
  categoryId: null,
  goalId: null,
  itemId: null,
  assumed: false,
  beforeCheck: false,
  toBeforeCheck: false,
  nextBill: false,
  personSince: null,
  notForBill: false,
  clientId: null,
  ...change,
})

/** What the sheet of an item sends when nothing was changed on it. */
export const formOf = (row: StoredItem, startsOn: ItemInput["startsOn"]): ItemInput => {
  const { id, version, entryKind, label, accountId, toAccountId, name, amount } = row
  const { categoryId, rule, isMainIncome, trialEnds, tracksUse, cancelUrl } = row
  if (label === "loan") throw new Error("a loan has a form of its own")
  return {
    ...{ id, version, entryKind, label, accountId, toAccountId, name, amount, categoryId },
    ...{ rule, startsOn, isMainIncome, trialEnds, tracksUse, cancelUrl },
  }
}
