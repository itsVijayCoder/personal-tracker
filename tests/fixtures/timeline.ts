import {
  type Account,
  type BalanceCheck,
  balanceOf,
  type CardAccount,
  cardFacts,
  type CardFacts,
  type CardStatement,
  changeOf,
  type Entry,
  followBills,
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
import { addDays, addMonths, type DateKey } from "@/shared/date"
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
  since: null,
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

/** An account that was checked this morning, or on another day. What is owed is below zero. */
export const holds = (account: Account, balance: number, date: DateKey = today): AccountState => ({
  account,
  balance,
  check: check({ accountId: account.id, amount: balance, date }),
  entries: [],
  closed: false,
})

/** The end of a day, where the clocks are those of UTC. */
export const overAt = (day: DateKey): number => Date.parse(`${addDays(day, 1)}T00:00:00Z`)

interface Billed {
  accountId: string
  statementDate: DateKey
  dueDate: DateKey
  amount: number
  /** By a payment of today, or of another day. */
  paid: number
  paidOn: DateKey
  reopened: boolean
  paidFromId: string
}

/** The account that pays the card, whichever that is. `snapshot` puts it in. */
const usual = "usual"

/** ₹3,000 on the everyday card, billed on 20 December and due on 8 January. */
export function bill(change: Partial<Billed> = {}): CardFacts {
  const { accountId = "card", statementDate = "2026-12-20", dueDate = "2027-01-08" } = change
  const { amount = 3_000_00, paid = 0, paidOn = today, reopened = false } = change
  const { paidFromId = usual } = change
  const endsOn = addMonths(statementDate, 1)
  return {
    accountId,
    bills: [{ statementDate, dueDate, endsOn, paidFromId, reopened, overAt: overAt(dueDate) }],
    tookBefore: [],
    looks: [{ date: statementDate, checkedAt: 0, ofStatement: true, owed: amount }],
    days: paid === 0 ? [] : [{ date: paidOn, after: 0, change: paid, paid, paidElse: 0 }],
  }
}

/** The facts of all cards among some accounts, which were looked at when the accounts were. */
export const cardsOf = (
  accounts: readonly AccountState[],
  bills: readonly CardFacts[] = [],
): readonly CardFacts[] =>
  accounts.flatMap(({ account, balance, check }) => {
    if (account.holder !== "me" || account.card === null) return []
    const owed = 0 - balance
    const look = { date: check.date, checkedAt: check.checkedAt, ofStatement: false, owed }
    const known = bills.find(({ accountId }) => accountId === account.id)
    const none = cardFacts(
      { account: { ...account, card: account.card }, statements: [], checks: [], entries: [] },
      today,
      overAt,
    )
    const payer = account.card.paidFromId
    const own = (known ?? none).bills.map((bill) => ({
      ...bill,
      paidFromId: bill.paidFromId === usual ? payer : bill.paidFromId,
    }))
    return [{ ...(known ?? none), bills: own, looks: [...(known?.looks ?? []), look] }]
  })

/** Facts for `snapshot`. `bills` are of its cards. */
export type Given = Partial<MoneySnapshot> & { bills?: readonly CardFacts[] }

/** ₹38,400 in the main bank and nothing else, with a cushion of ₹10,000. */
export const snapshot = ({
  bills = [],
  accounts = [holds(bank, 38_400_00)],
  ...change
}: Given = {}): MoneySnapshot => ({
  ...{ today, accounts },
  items: [],
  plans: [],
  payments: [],
  details: {},
  cards: cardsOf(accounts, bills),
  assumed: [],
  settings: { cushion: 10_000_00, cardsPaidFrom: "now", monthStart: "payday" },
  everydayToday: {},
  waitsSince: {},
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

/** The snapshot of a whole history, with what the app takes as paid for the bills of its cards. */
export function snapshotOf(history: History, isOver = overAt): MoneySnapshot {
  const { accounts, checks, statements, items, settings } = history
  const checksOf = (id: string) => checks.filter(({ accountId }) => accountId === id)
  const isCard = (account: Account): account is CardAccount =>
    account.holder === "me" && account.card !== null
  const cards = accounts.filter(isCard).map((account) => {
    const own = statements.filter(({ accountId }) => accountId === account.id)
    const touching = history.entries.filter((entry) => changeOf(entry, account.id) !== 0)
    const record = { account, statements: own, checks: checksOf(account.id), entries: touching }
    return cardFacts(record, today, isOver)
  })
  const entries = cards
    .flatMap((facts) => followBills(facts, history.entries, today))
    .reduce((all, { before, after }) => {
      const others = all.filter(({ id }) => id !== before?.id)
      return after === undefined ? others : [...others, after]
    }, history.entries)
  const facts = {
    today,
    settings,
    items,
    plans: [],
    payments: [],
    details: {},
    mainIncome: mainIncomeOf(items, today),
    accounts: accounts.flatMap((account): AccountState[] => {
      const last = latestCheck(checksOf(account.id))
      if (last === null) return []
      const balance = balanceOf(account, last, entries, today)
      const isLoan = account.holder === "me" && account.loan !== null
      const own = entries.filter((entry) => isLoan && changeOf(entry, account.id) !== 0)
      return [{ account, balance, check: last, entries: own, closed: false }]
    }),
    cards,
  } as const
  const assumed = entries.filter((entry) => entry.assumed)
  return { ...facts, assumed, everydayToday: spentToday(entries, today), waitsSince: {} }
}
