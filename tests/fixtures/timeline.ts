import {
  type Account,
  type BalanceCheck,
  balanceOf,
  type CardAccount,
  type CardBill,
  cardBills,
  type CardStatement,
  changeOf,
  type Entry,
  latestCheck,
} from "@/modules/money/domain"
import {
  type AccountState,
  type Item,
  type ItemState,
  mainIncomeOf,
  type MoneySettings,
  type MoneySnapshot,
  spentToday,
} from "@/modules/timeline/domain"
import { bank, check } from "./money"

/** Christmas Day 2026, a Friday. */
export const today = "2026-12-25"

/** Rent of ₹22,000 on the 5th of each month, from the main bank, since June, unless told otherwise. */
export const item = (change: Partial<Item> = {}): Item => ({
  id: "rent",
  seriesId: "rent",
  entryKind: "out",
  label: "bill",
  accountId: "bank",
  toAccountId: null,
  goalId: null,
  name: "Rent",
  amount: 22_000_00,
  categoryId: null,
  rule: { repeats: "month", every: 1, day: 5 },
  startsOn: "2026-06-05",
  endsOn: null,
  isMainIncome: false,
  trialEnds: null,
  ...change,
})

/** ₹80,000 on the 31st of each month into the main bank, all paid so far, unless told otherwise. */
export const salary = (change: Partial<Item> = {}): Item =>
  item({
    id: "salary",
    seriesId: "salary",
    entryKind: "in",
    label: "income",
    name: "Salary",
    amount: 80_000_00,
    rule: { repeats: "month", every: 1, day: 31 },
    startsOn: "2026-12-31",
    isMainIncome: true,
    ...change,
  })

/** An item that happens once. */
export const once = (startsOn: Item["startsOn"], change: Partial<Item> = {}): Item =>
  item({ id: `once on ${startsOn}`, rule: { repeats: "once" }, startsOn, ...change })

/** Items with nothing settled yet. */
export const open = (...items: readonly Item[]): readonly ItemState[] =>
  items.map((item) => ({ item, settlements: [] }))

/** An account that was checked this morning. What is owed is below zero. */
export const holds = (account: Account, balance: number): AccountState => ({
  account,
  balance,
  check: check({ accountId: account.id, amount: balance, date: today }),
  entries: [],
})

/** ₹3,000 on the everyday card, billed on 20 December and due on 8 January. */
export const bill = ({
  paid,
  ...change
}: Partial<CardBill> & { /** By any payment. */ paid?: number } = {}): CardBill => ({
  accountId: "card",
  statementDate: "2026-12-20",
  dueDate: "2027-01-08",
  amount: 3_000_00,
  confirmed: true,
  reopened: false,
  payments: paid === undefined ? [] : [{ id: "paid", amount: paid, date: today }],
  refundedLate: 0,
  countedFrom: null,
  checkedSince: [],
  atDue: null,
  ...change,
})

/** ₹38,400 in the main bank and nothing else, with a cushion of ₹10,000. */
export const snapshot = (change: Partial<MoneySnapshot> = {}): MoneySnapshot => ({
  today,
  accounts: [holds(bank, 38_400_00)],
  items: [],
  details: {},
  bills: [],
  assumed: [],
  settings: { cushion: 10_000_00, cardsPaidFrom: "now", monthStart: "payday" },
  everydayToday: {},
  mainIncome: null,
  ...change,
})

/** Everything that was ever stored, as the server has it. */
export interface History {
  accounts: readonly Account[]
  checks: readonly BalanceCheck[]
  entries: readonly Entry[]
  statements: readonly CardStatement[]
  items: readonly ItemState[]
  settings: MoneySettings
}

/** The snapshot of a whole history. */
export function snapshotOf(history: History): MoneySnapshot {
  const { accounts, checks, entries, statements, items, settings } = history
  const checksOf = (id: string) => checks.filter(({ accountId }) => accountId === id)
  const isCard = (account: Account): account is CardAccount =>
    account.holder === "me" && account.card !== null
  const facts = {
    today,
    settings,
    items,
    details: {},
    mainIncome: mainIncomeOf(items, today),
    accounts: accounts.flatMap((account): AccountState[] => {
      const last = latestCheck(checksOf(account.id))
      if (last === null) return []
      const balance = balanceOf(account, last, entries, today)
      const isLoan = account.holder === "me" && account.loan !== null
      const own = entries.filter((entry) => isLoan && changeOf(entry, account.id) !== 0)
      return [{ account, balance, check: last, entries: own }]
    }),
    bills: accounts.filter(isCard).flatMap((account) => {
      const own = statements.filter(({ accountId }) => accountId === account.id)
      return cardBills({ account, checks: checksOf(account.id), entries, statements: own }, today)
    }),
  } as const
  const assumed = entries.filter((entry) => entry.assumed)
  return { ...facts, assumed, everydayToday: spentToday(entries, today) }
}
