import * as fc from "fast-check"
import { expect, it } from "vitest"
import {
  type AccountInput,
  type Entry,
  type EntryInput,
  type ListedAccount,
  type MoneyLists,
  nextOn,
} from "../../src/modules/money/domain"
import {
  clearedLoans,
  debtOf,
  isLoanPayment,
  type MoneySnapshot,
  nextToPay,
  openOccurrences,
  payoffWith,
  plannedUntil,
  planFor,
  raised,
  type StoredItem,
  type StoredSettlement,
} from "../../src/modules/timeline/domain"
import { addDays, addMonths, type DateKey } from "../../src/shared/date"
import { AppError } from "../../src/shared/errors"
import { newId } from "../../src/shared/id"
import { runJob } from "../card-bills/play"
import { cardInUse, cardSinceCheck } from "../fixtures/card-in-use"
import { accountRow, cardRow, checkRow, idOf, itemRow, startTypes, typeOf } from "../fixtures/lists"
import { checkFor, rowsFor } from "../helpers/check-balance"
import { plannedOnClosed } from "../helpers/on-closed"
import { expectTooLate } from "../helpers/too-late"
import { type MoneyApp, openMoney } from "../memory/money-app"
import { cases, time } from "../properties/check-rows"

/*
 * The whole life of the payment of a loan: everything that can change it, or one of its dates, in any
 * order and with time in between. After each step
 *
 * - one payment of a loan goes on at most, and it has no end,
 * - its page says that nothing pays it exactly when nothing does,
 * - no month comes twice, but where somebody starts it again in a month that was paid,
 * - what the loan held before the days that the step is about stays,
 * - Undo brings back every row,
 * - what waits in an earlier payment goes on waiting, and a new one leaves no month out.
 *
 * And what the page promises is what happens: a copy of the household lives on until the day on which
 * each loan is to be gone, and the job stores every payment on its day, with its amount, and the
 * interest that was said.
 *
 * `waysTo` has every use case that can change a payment of a loan, the account that pays it, or what
 * is known of its days. The others cannot: no item can be made a payment of a loan, and the bills of cards, people, goals,
 * categories and budgets know nothing of one. Which amounts a screen shows before something is
 * stored is in `previews`.
 */

const today: DateKey = "2026-12-25"
const loans = ["Bike loan", "Car loan"] as const
const [bank, savings, card] = [idOf("Main bank"), idOf("Savings"), idOf("Everyday card")]

const steps = fc.record({
  wait: fc.oneof(
    { weight: 5, arbitrary: fc.constantFrom(0, 0, 0, 1, 3) },
    { weight: 3, arbitrary: fc.nat(30) },
    { weight: 1, arbitrary: fc.nat(100) },
  ),
  runsJob: fc.constantFrom(true, true, true, false),
  loan: fc.constantFrom(loans[0], loans[0], loans[0], loans[1]),
  /** Which of the things that can be done then, or the one that came after the last one least often. */
  pick: fc.nat(9_999),
  isNew: fc.boolean(),
  sum: fc.integer({ min: 1, max: 8 }).map((one) => one * 400_00),
  terms: fc.record(
    {
      payment: fc.constantFrom(500_00, 900_00, 2_000_00),
      paymentDay: fc.constantFrom(1, 5, 12, 20, 28),
      rateBps: fc.constantFrom(null, 0, 1_200, 2_400),
      paidFromId: fc.constantFrom(bank, savings),
    },
    { requiredKeys: [] },
  ),
  late: fc.constantFrom(0, 0, 0, 2, 6),
  answer: fc.constantFrom<"reopened" | "skipped">("reopened", "reopened", "skipped"),
  undoes: fc.constantFrom(false, false, false, true),
  /** Whether a copy lives on from here. */
  looksAhead: fc.constantFrom(false, false, false, true),
})
type Step = (typeof steps extends fc.Arbitrary<infer T> ? T : never) & { wants?: string }

const terms = fc.record({
  owed: fc.constantFrom(0, 300_00, 1_500_00, 3_500_00, 6_000_00),
  day: fc.constantFrom(1, 5, 12, 20, 28),
  rateBps: fc.constantFrom(null, 0, 1_200),
  accountId: fc.constantFrom(bank, savings),
})
/** Another payment day, for a chain that comes to nothing with most of them. Its steps are on one day. */
const onDay = (wants: string, ...days: (1 | 5 | 12 | 20 | 28)[]) => ({ wants, days, wait: 0 })
/** What is done first in most households, as it takes many steps in the right order, within days. */
const chains: readonly (readonly (string | ReturnType<typeof onDay>)[])[] = [
  ["pay all", "stop", "borrow", "start again", "new terms"],
  ["pay all", "stop", "borrow", "start again", "make it my plan"],
  ["new terms", "pay all", "stop", "borrow", "start again"],
  ["pay all", "stop", "new terms", "borrow", "start again", "new terms"],
  ["pay all", "close", "new terms while closed", "show again", "new terms"],
  ["pay all with a date", "stop", "delete", "new terms"],
  [
    "pay all with a date",
    "stop",
    "empty what pays",
    "close what pays",
    "delete of a date, reopened",
  ],
  ["pay a date", "skip a date", "delete of a date, reopened", "make it my plan"],
  // A day that waits, and is no day of the payment once that has another one.
  [
    ...["pay a date", "delete of a date, reopened", onDay("new terms", 28), "pay a date"],
    ...["make it my plan", onDay("new terms", 1, 5, 12)],
  ],
  // The same weeks later, when the other day is over in that month, and then it has its day again.
  [
    ...[onDay("new terms", 28), { wants: "pay a date", days: [], wait: 22 }],
    ...["delete of a date, reopened", onDay("new terms", 1, 5, 12), onDay("new terms", 28)],
  ],
  ["pay all with a date", "stop", "plan to borrow", "the loan gave it as planned"],
  ["pay all with a date", "look at it", "stop", "plan to borrow", "the loan gave it as planned"],
  ["pay all with a date", "move its payment", "it went elsewhere", "make it my plan"],
  ["pay all", "stop", "borrow", "start again", "pay all", "close", "show again"],
]
const begins = fc
  .record({
    chain: fc.constantFrom(...chains),
    after: fc.nat(30),
    steps: fc.array(steps, { minLength: 7, maxLength: 7 }),
    waits: fc.array(fc.constantFrom(0, 0, 0, 1, 4), { minLength: 7, maxLength: 7 }),
  })
  .map(({ chain, after, steps: all, waits }) =>
    chain.flatMap((one, index) => {
      const step = all[index]
      if (step === undefined) return []
      const isOneDay = chain.some((other) => typeof other !== "string")
      const { wants, days, ...own } = typeof one === "string" ? onDay(one) : one
      const wait = isOneDay ? own.wait : index === 0 ? after : (waits[index] ?? 0)
      const paymentDay = days[step.pick % days.length]
      const terms = paymentDay === undefined ? step.terms : { ...step.terms, paymentDay }
      return [{ ...step, wants, wait, terms, loan: loans[0], undoes: false, looksAhead: false }]
    }),
  )
const drawn = fc.record({
  first: fc.option(begins, { freq: 3, nil: [] }),
  ...{ bike: terms, car: terms },
  /** The card was in use for months, as most are. */
  inUse: fc.constantFrom(true, true, true, false),
  steps: fc.array(steps, { minLength: 4, maxLength: 12, size: "max" }),
  /** How often the copies look at the app. */
  every: fc.array(fc.integer({ min: 12, max: 45 }), { minLength: 1, maxLength: 4 }),
})
type Drawn = typeof drawn extends fc.Arbitrary<infer T> ? T : never

const open = ({ bike, car, inUse }: Drawn) => {
  const ofCard = (inUse ? cardInUse : cardSinceCheck)(9_000_00)
  const all = [
    { name: loans[0], ...bike },
    { name: loans[1], ...car },
  ]
  return openMoney({
    accountTypes: startTypes,
    accounts: [
      accountRow("Main bank"),
      accountRow("Savings", { position: 1, typeId: typeOf("Savings").id }),
      cardRow("Everyday card", { position: 2, statementDay: 10, dueDay: 28 }),
      ...all.map(({ name }, index) =>
        accountRow(name, { position: 3 + index, typeId: typeOf("Loan").id }),
      ),
    ],
    balanceChecks: [
      checkRow("Main bank", 9_00_000_00, { date: "2026-12-20", checkedAt: 1 }),
      checkRow("Savings", 9_00_000_00, { date: "2026-12-20", checkedAt: 1 }),
      ...ofCard.balanceChecks,
      ...all.map(({ name, owed }) =>
        checkRow(name, 0 - owed, { date: "2026-12-20", checkedAt: 1 }),
      ),
    ],
    transactions: ofCard.transactions,
    items: all.map(({ name, day, rateBps, accountId }) =>
      itemRow(name, {
        ...{ entryKind: "move", label: "loan", toAccountId: idOf(name), seriesId: idOf(name) },
        ...{ startsOn: addMonths(day > 25 ? today : "2027-01-01", 0, day), amount: 500_00 },
        ...{ rule: { repeats: "month", every: 1, day }, rateBps, accountId },
      }),
    ),
  })
}

const tables = [
  ...(["accounts", "balanceChecks", "items", "settlements", "transactions"] as const),
  ...(["accountTypes", "cardStatements", "settings", "goals"] as const),
]
type Rows = Awaited<ReturnType<typeof rowsOf>>
async function rowsOf(app: MoneyApp) {
  const [accounts, balanceChecks, items, settlements, transactions] = await Promise.all([
    ...([app.rows("accounts"), app.rows("balanceChecks"), app.rows("items")] as const),
    ...([app.rows("settlements"), app.rows("transactions")] as const),
  ])
  return { accounts, balanceChecks, items, settlements, transactions }
}

/** The same household once more, on which time can pass. */
async function copyOf(app: MoneyApp): Promise<MoneyApp> {
  const all = await Promise.all(tables.map(async (name) => [name, await app.rows(name)] as const))
  const copy = await openMoney(Object.fromEntries(all))
  Object.assign(copy.clock, app.clock)
  return copy
}

const on = (app: MoneyApp, day: DateKey, minute = 0) => {
  app.clock.today = day
  app.clock.now = Date.parse(`${day}T06:30:00Z`) + minute * 60_000
}

/** The payments of a loan, the one that holds now or held last first. */
const paymentsIn = ({ items }: Pick<Rows, "items">, loanId: string): StoredItem[] =>
  items
    .filter((item) => isLoanPayment(item) && item.toAccountId === loanId)
    .toSorted(
      (one, two) =>
        two.startsOn.localeCompare(one.startsOn) ||
        Number(two.endsOn === null) - Number(one.endsOn === null),
    )
const settledIn = ({ items, settlements }: Rows, loanId: string): StoredSettlement[] => {
  const ids = new Set(paymentsIn({ items }, loanId).map(({ id }) => id))
  return settlements.filter(({ itemId, result }) => ids.has(itemId) && result !== "reopened")
}
/** The days of which somebody said that they have not gone out yet. */
const notOutIn = ({ items, settlements }: Rows, loanId: string): ReadonlySet<DateKey> => {
  const ids = new Set(paymentsIn({ items }, loanId).map(({ id }) => id))
  return new Set(
    settlements
      .filter(({ itemId, result }) => ids.has(itemId) && result === "reopened")
      .map(({ date }) => date),
  )
}
/**
 * The days of its payments but one that somebody said have not gone out, and that wait for them. What
 * waited when the loan was closed waits again as soon as it is shown.
 */
function waitingIn({ accounts, items, settlements }: Rows, loanId: string, but: string): DateKey[] {
  const isClosed = accounts.some(({ id, closedAt }) => id === loanId && closedAt !== null)
  return paymentsIn({ items }, loanId).flatMap((item) =>
    settlements
      .filter(({ itemId, result }) => itemId === item.id && itemId !== but && result === "reopened")
      .filter(() => item.status === "active" || isClosed)
      // Once its payment has another day, it is no day of it any more.
      .filter(({ date }) => "day" in item.rule && addMonths(date, 0, item.rule.day) === date)
      .filter(({ date }) => date >= item.startsOn && (item.endsOn === null || date <= item.endsOn))
      .map(({ date }) => date),
  )
}
const monthOf = (day: DateKey) => day.slice(0, 7)

interface Now {
  lists: MoneyLists
  snapshot: MoneySnapshot
  rows: Rows
  onClosed: readonly string[]
  held: Awaited<ReturnType<typeof heldIn>>["held"]
  /** The last days of those months. */
  months: readonly DateKey[]
}
/** What each loan holds, and what it held at the end of each month before. */
async function heldIn(app: MoneyApp) {
  const { balances, months } = await app.history({ months: 6 })
  const { accounts } = await app.lists()
  const held = Object.fromEntries(
    accounts
      .filter(({ loan }) => loan !== null)
      .map(({ id, balance }) => [
        id,
        { now: balance, ends: balances.find(({ accountId }) => accountId === id)?.ends },
      ]),
  )
  // What was held before the first of them comes first.
  const [first] = months
  const before = first === undefined ? [] : [addDays(first.start, -1)]
  return { held, months: [...before, ...months.map(({ end }) => end)] }
}
const nowIn = async (app: MoneyApp): Promise<Now> => ({
  ...{ lists: await app.lists(), snapshot: await app.snapshot() },
  ...{ rows: await rowsOf(app), ...(await heldIn(app)), onClosed: await plannedOnClosed(app) },
})

const typed = (app: MoneyApp, from: string, to: string, amount: number): EntryInput => ({
  ...{ id: newId(), version: 0, kind: "move", note: "", accountId: from, toAccountId: to },
  ...{ amount, date: app.clock.today, categoryId: null, beforeCheck: false, toBeforeCheck: false },
})
const asTyped = ({
  id,
  version,
  kind,
  accountId,
  toAccountId,
  ...row
}: Entry & { version: number }) => ({
  ...{
    id,
    version,
    kind,
    accountId,
    toAccountId,
    amount: row.amount,
    date: row.date,
    note: row.note,
  },
  ...{ categoryId: null, beforeCheck: row.beforeCheck, toBeforeCheck: row.toBeforeCheck },
})

const isStopped = ({ closed, payment, balance }: ListedAccount) =>
  !closed && payment?.stopped === true && balance < 0

const formOf = (account: ListedAccount, change: AccountInput["details"]): AccountInput => {
  const { id, version, name, typeId, behaviour, colour, loan, payment } = account
  if (loan === null || payment === null) throw new Error("no loan")
  return {
    ...{ id, version, name, typeId, behaviour, colour, opening: null },
    details: {
      ...{ rateBps: loan.rateBps, paymentDay: loan.paymentDay },
      ...{ payment: payment.amount, paidFromId: payment.paidFromId, ...change },
    },
  }
}

interface Done {
  changeId: string | null
}
type Ways = Record<string, () => Promise<Done>>

/** Everything that can be done to a loan now that reaches its payment or one of its dates. */
function waysTo(
  app: MoneyApp,
  { loan: name, sum, terms, late, answer }: Step,
  { lists, snapshot, rows }: Now,
): Ways {
  const account = lists.accounts.find((one) => one.name === name)
  const ways: Ways = {}
  if (account === undefined) {
    const { id: typeId, behaviour } = typeOf("Loan")
    ways.add = () =>
      app.saveAccount({
        ...{ id: newId(), version: 0, name, typeId, behaviour, colour: "ink", opening: sum },
        details: { rateBps: 1_200, payment: 500_00, paymentDay: 5, paidFromId: bank, ...terms },
      })
    return ways
  }
  const { id, version, closed, balance, payment } = account
  const other = lists.accounts.find((one) => one.id === savings)
  if (other?.closed) ways["show what pays again"] = () => app.reopenAccount(other)
  else if (other?.balance === 0)
    ways["close what pays"] = () => app.closeAccount({ ...other, insteadId: null })
  else if (other !== undefined)
    ways["empty what pays"] = () =>
      app.saveEntry(
        other.balance > 0
          ? typed(app, savings, bank, other.balance)
          : typed(app, bank, savings, -other.balance),
      )
  const debt = debtOf(snapshot)
  const notFor = snapshot.items.map(({ item }) => item.id)
  const enter = (entry: EntryInput) => app.saveEntry({ ...entry, notFor })
  const owing = debt.loans.find((one) => one.id === id)
  const day = addDays(snapshot.today, -late)

  const plan = planFor(debt, sum)
  if (plan?.loan.id === id) {
    const { was, now, payerId, from } = plan
    ways["make it my plan"] = async () => {
      const saved = await app.saveLoanPlan({ loanId: id, was, now, payerId, from })
      const [shown, stored] = [raised(snapshot, { loanId: id, amount: now }), await app.snapshot()]
      const aheadIn = (then: MoneySnapshot) =>
        plannedUntil(then, addDays(then.today, 100)).map(({ on, due, amount }) => [on, due, amount])
      expect(aheadIn(shown), "what the plan shows").toEqual(aheadIn(stored))
      expect(payoffWith(snapshot, sum), "the slider").toEqual(payoffWith(stored, 0))
      return saved
    }
  }
  ways[isStopped(account) ? "start again" : closed ? "new terms while closed" : "new terms"] = () =>
    app.saveAccount(formOf(account, terms))
  const cleared = clearedLoans(snapshot).find((one) => one.id === id)
  if (cleared !== undefined) {
    const { amount } = cleared
    ways.stop = () => app.endLoanPayment({ loanId: id, amount, to: null })
    const next = nextToPay(debt)
    if (next?.state != null && next.payerId !== null) {
      const to = { loanId: next.id, was: next.state.payment, payerId: next.payerId }
      ways["move its payment"] = () => app.endLoanPayment({ loanId: id, amount, to })
    }
  }
  if (closed) ways["show again"] = () => app.reopenAccount({ id, version })
  else if (balance === 0) ways.close = () => app.closeAccount({ id, version, insteadId: null })

  if (!closed) {
    ways.borrow = () => enter({ ...typed(app, id, bank, sum), date: day })
    if (balance < 0) {
      const part = Math.min(sum, -balance)
      ways.pay = () => enter({ ...typed(app, bank, id, part), date: day })
      ways["pay all"] = () => enter(typed(app, bank, id, -balance))
    }
    const isInto = lists.accounts.find((one) => one.id === card)?.balance ?? 0
    if (isInto < 0)
      ways["move from the card"] = () =>
        app.moveToLoan({
          ...{ id: newId(), cardId: card, loanId: id, newLoan: null },
          amount: Math.min(sum, -isInto),
        })
    const planned = snapshot.items.find(({ item }) => item.name === `Plan of ${name}`)
    const row = rows.items.find((item) => item.id === planned?.item.id)
    if (row !== undefined)
      ways["end what is planned"] = () => app.endItem({ id: row.id, version: row.version })
    else
      for (const gives of [true, false])
        ways[gives ? "plan to borrow" : "plan to pay"] = () =>
          app.saveItem({
            ...{ id: newId(), version: 0, entryKind: "move", label: "move", categoryId: null },
            ...{ name: `Plan of ${name}`, amount: sum, goalId: null, rule: { repeats: "once" } },
            ...{ accountId: gives ? id : bank, toAccountId: gives ? bank : id },
            ...{ startsOn: addDays(snapshot.today, 1 + (sum / 400_00) * 3), isMainIncome: false },
            ...{ trialEnds: null, tracksUse: false, cancelUrl: null },
          })
    const amount = [0, balance + sum, -sum][late % 3] ?? 0
    ways["look at it"] = () => {
      const figures = { accountId: id, amount }
      const asked = rowsFor(snapshot, id, amount)
      const answers = Object.fromEntries(
        asked.map((one, index) => [one.name, (sum / 400_00 + index) % 2 === 0]),
      )
      return app.checkBalance(checkFor(snapshot, figures, { answers }))
    }
  }

  // Its dates.
  const own = new Set(paymentsIn(rows, id).map((item) => item.id))
  const openDates = snapshot.items
    .filter(({ item }) => own.has(item.id))
    .flatMap((state) =>
      openOccurrences(state, snapshot.today, addDays(snapshot.today, 40)).map(({ due }) => ({
        ...{ itemId: state.item.id, date: due },
      })),
    )
    .toSorted((one, two) => one.date.localeCompare(two.date))
  const [next] = openDates
  if (next !== undefined) {
    if (owing !== undefined && owing.owed > 0) {
      ways["pay a date"] = () => app.settle({ ...next, result: "paid" })
      const entry = typed(app, bank, id, owing.owed)
      ways["pay all with a date"] = () => app.settle({ ...next, result: "paid", entry })
      const loose = rows.transactions.find(
        (one) => one.toAccountId === id && one.itemId === null && one.accountId !== card,
      )
      if (loose !== undefined)
        ways["it was for a date"] = () =>
          app.settle({ ...next, result: "paid", entry: asTyped(loose) })
    }
    ways["skip a date"] = () => app.settle({ ...next, result: "skipped" })
  }
  const taken = rows.settlements
    .filter(({ itemId, result }) => own.has(itemId) && result === "paid")
    .find(({ transactionId }) => rows.transactions.find((one) => one.id === transactionId)?.assumed)
  const waiting = taken ?? openDates.find(({ date }) => date <= snapshot.today)
  if (waiting !== undefined) {
    const { itemId, date } = waiting
    ways["not yet"] = () => app.settle({ itemId, date, result: "reopened" })
  }

  // What paid it last.
  const entry = rows.transactions
    .filter((one) => one.toAccountId === id && !one.assumed)
    .toSorted((one, two) => two.enteredAt - one.enteredAt || two.id.localeCompare(one.id))
    .at(late === 6 ? 1 : 0)
  if (entry !== undefined) {
    const isOfDate = entry.itemId !== null
    const bill = isOfDate ? answer : undefined
    const of = isOfDate ? ` of a date, ${answer}` : ""
    const input = asTyped(entry)
    ways[`another amount${isOfDate ? " of a date" : ""}`] = () => enter({ ...input, amount: sum })
    ways[`it went elsewhere${of}`] = () =>
      enter({ ...input, accountId: bank, toAccountId: savings, bill })
    ways[`the loan gave it${of}`] = () =>
      enter({ ...input, accountId: id, toAccountId: bank, bill })
    const plan = snapshot.items.find(({ item }) => item.accountId === id)
    const [due] = plan ? openOccurrences(plan, snapshot.today, addDays(snapshot.today, 40)) : []
    if (plan !== undefined && due !== undefined && !closed) {
      const date = { itemId: plan.item.id, date: due.due, result: "paid" as const }
      const given = { ...input, accountId: id, toAccountId: bank, bill }
      ways[`the loan gave it as planned${of}`] = () => app.settle({ ...date, entry: given })
    }
    ways[`delete${of}`] = () => app.removeEntry({ id: entry.id, version: entry.version, bill })
  }
  if (payment === null) throw new Error("no payment")
  return ways
}

/** The first day of which a step changes something. Null when it changes no entry and no look. */
function firstTouched(before: Rows, after: Rows): DateKey | null {
  const days = (["transactions", "balanceChecks"] as const).flatMap((table) => {
    const say = (rows: Rows) =>
      new Map(
        rows[table].map((row) => [
          row.id,
          JSON.stringify({ ...row, version: 0, updatedAt: 0, itemId: null, assumed: null }),
        ]),
      )
    const [was, is] = [say(before), say(after)]
    return [...before[table], ...after[table]]
      .filter(({ id }) => was.get(id) !== is.get(id))
      .map(({ date }) => date)
  })
  return days.toSorted()[0] ?? null
}

/** What was there, without what each store counts up. Only what somebody did is taken back. */
const plainly = (rows: Rows) =>
  Object.fromEntries(
    Object.entries(rows).map(([name, all]) => [
      name,
      all
        .filter((row) => !("assumed" in row && row.assumed && row.itemId === null))
        .map((row) => ({ ...row, version: 0, updatedAt: 0 }))
        .toSorted((one, two) => one.id.localeCompare(two.id)),
    ]),
  )

/** A loan with its payments and their dates, for whoever reads why this fails. */
function inWords({ lists, rows }: Now, loanId: string): string {
  const account = lists.accounts.find(({ id }) => id === loanId)
  const payments = paymentsIn(rows, loanId).map(({ id, amount, startsOn, endsOn, status }) => {
    const dates = rows.settlements
      .filter(({ itemId }) => itemId === id)
      .map(({ date, result }) => `${date} ${result}`)
    return `${String(amount / 100)} from ${startsOn} to ${endsOn ?? "on"} ${status} [${dates.join(", ")}]`
  })
  const holds = String((account?.balance ?? 0) / 100)
  return `${account?.name ?? "gone"} ${account?.closed ? "closed " : ""}${holds}; ${payments.join("; ")}`
}

/** What has to hold after every step. `asked` are the months in which somebody started it again. */
function holds(now: Now, asked: ReadonlySet<string>, what: string): void {
  const { snapshot, rows, lists } = now
  const debt = debtOf(snapshot)
  expect(now.onClosed, `${what}: planned on an account that is closed`).toEqual([])
  const gone = [0, 400_00, 2_000_00].map((extra) => {
    const said = payoffWith(snapshot, extra)
    return said.ends === "on" ? said : null
  })
  for (const [index, more] of gone.entries()) {
    const less = gone[index - 1]
    if (less == null) continue
    expect(more && more.date <= less.date, `${what}: gone with more, ${less.date}`).toBe(true)
    if (more?.date === less.date) expect(more.months, `${what}: months`).toBe(less.months)
  }
  for (const { id, name, closed, balance, payment } of lists.accounts) {
    const all = paymentsIn(rows, id)
    const [last] = all
    if (last === undefined) continue
    const goOn = all.filter(({ status, endsOn }) => status === "active" && endsOn === null)
    expect(goOn.length, `${what}: payments of ${name} that go on`).toBeLessThanOrEqual(1)
    if (last.status === "active")
      expect(last.endsOn, `${what}: the payment of ${name} goes on`).toBeNull()
    if (closed) expect(goOn, `${what}: ${name} is closed`).toEqual([])
    const owing = debt.loans.find((one) => one.id === id)
    if (!closed && balance < 0) {
      expect(owing?.state === null, `${what}: nothing pays ${name}`).toBe(payment?.stopped)
      expect(goOn.length, `${what}: what pays ${name}`).toBe(payment?.stopped === true ? 0 : 1)
    }
    const open = snapshot.items
      .filter(({ item }) => isLoanPayment(item) && item.toAccountId === id)
      .flatMap((state) => openOccurrences(state, snapshot.today, addDays(snapshot.today, 100)))
    const ahead = open.map(({ due }) => due)
    // It waits wherever that day is planned, whatever it was planned with when somebody said so.
    const notOut = notOutIn(rows, id)
    expect(
      open.filter(({ reopened }) => reopened).map(({ due }) => due),
      `${what}: what waits of ${name}`,
    ).toEqual(ahead.filter((due) => notOut.has(due)))
    const months = [...ahead, ...settledIn(rows, id).map(({ date }) => date)].map(monthOf)
    for (const month of new Set(months)) {
      const most = asked.has(`${id} ${month}`) ? 2 : 1
      const times = months.filter((one) => one === month).length
      expect(times, `${what}: ${month} of ${name}`).toBeLessThanOrEqual(most)
    }
  }
}

/**
 * The next payment of a loan is no later than in its own month, whatever it costs by then, or on the
 * next such day where that one is over. Somebody who starts it again gets the next day that they chose.
 */
function leavesNoMonthOut(before: Now, after: Now, loanId: string, what: string): void {
  const isChange = /^(new terms|make it my plan|move its payment|start again)/.test(what)
  const [was, is] = [before, after].map(({ rows }) => paymentsIn(rows, loanId)[0])
  if (!isChange || was === undefined || is === undefined) return
  if (is.status === "ended" && was.status === "active") return
  const isAnew = was.status === "ended" && is.status === "active"
  // A day of an earlier payment that waits for a person ahead is still the payment of its month.
  const waiting = waitingIn(after.rows, loanId, is.id)
  const lost = waitingIn(before.rows, loanId, was.id).filter((day) => !waiting.includes(day))
  expect(lost, `${what}: what waits in an earlier payment`).toEqual([])
  const over = [...settledIn(before.rows, loanId).map(({ date }) => date), ...waiting].reduce(
    (last, date) => (date > last ? date : last),
    after.snapshot.today,
  )
  const day = "day" in is.rule ? is.rule.day : 1
  const nextOf = (now: Now, item: StoredItem) =>
    item.startsOn > over
      ? item.startsOn
      : now.snapshot.items
          .filter((state) => state.item.id === item.id)
          .flatMap((state) => openOccurrences(state, over, addDays(over, 62)))
          .find(({ due }) => due > over)?.due
  const [next, first] = [nextOf(before, was), nextOf(after, is)]
  if (next === undefined && !isAnew) return
  const sameMonth = next === undefined || isAnew ? over : addMonths(next, 0, day)
  const due = sameMonth > over ? sameMonth : nextOn(day, over)
  if (isAnew) expect(first, `${what}: the next such day`).toBe(due)
  else if (first !== undefined) expect(first <= due, `${what}: ${first} after ${due}`).toBe(true)
}

/** Lives on until each loan is gone by what its page says, and compares what was stored by then. */
async function livesOn(
  from: MoneyApp,
  { every }: Pick<Drawn, "every">,
  { count, story }: { count: (what: string) => void; story: string[] },
) {
  const app = await copyOf(from)
  const start = await app.snapshot()
  const first = start.today
  const until = addDays(first, 100)
  const isOwn = ({ item }: { item: MoneySnapshot["items"][number]["item"] }) => isLoanPayment(item)
  const promised = plannedUntil(start, until).filter(isOwn)
  const plans = debtOf(start).loans.map(({ id, name, state, alone }) => ({
    ...{ id, name, owed: state?.owed ?? null, alone },
  }))
  for (const { id, name, alone } of debtOf(start).loans) {
    if (alone?.ends !== "never") continue
    const then = debtOf(raised(start, { loanId: id, amount: alone.smallest })).loans
    const ends = then.find((one) => one.id === id)?.alone?.ends
    expect(ends, `${name} with the least that clears it`).not.toBe("never")
  }
  const before = new Set((await rowsOf(app)).transactions.map(({ id }) => id))
  const last = addMonths(first, 26)
  const ends = plans.flatMap(({ alone }) =>
    alone?.ends === "on" && alone.date <= last ? [alone.date] : [],
  )
  const end = [until, ...ends].reduce((one, two) => (one > two ? one : two))
  // What a loan gives waits for a person, as does what has not gone out. They say so on its day.
  const answers = start.items.flatMap((state) =>
    openOccurrences(state, first, end)
      .filter(({ reopened }) => reopened || !isOwn(state))
      .map((date) => date.on),
  )
  const stops = new Set([...answers, ...ends, addDays(end, 1)])
  for (let [day, index] = [first, 0]; day < end; index++) {
    stops.add(day)
    day = addDays(day, every[index % every.length] ?? 30)
  }

  const balances = new Map<string, number>()
  for (const day of [...stops].toSorted()) {
    on(app, day, 600)
    await runJob(app)
    for (;;) {
      const now = await app.snapshot()
      const [waits] = plannedUntil(now, day).filter((one) => one.waits || one.awaited)
      if (waits === undefined) break
      const { item, due, amount } = waits
      // Somebody pays what has not gone out today, and confirms what a loan gave on its own day. If
      // they have seen since what it owes, that was without it, as the figures take it.
      const giver = now.accounts.find(({ account }) => account.id === item.accountId)
      const isGift = giver?.account.holder === "me" && giver.account.loan !== null
      const seenOn = giver?.check.date ?? due
      const entry = {
        ...typed(app, item.accountId, item.toAccountId ?? "", amount),
        ...(isGift && { date: seenOn }),
      }
      const isTyped = !isGift || seenOn >= due
      await app.settle({ itemId: item.id, date: due, result: "paid", ...(isTyped && { entry }) })
    }
    for (const { account, balance } of (await app.snapshot()).accounts)
      balances.set(`${account.id} ${day}`, balance)
  }

  const { transactions, settlements } = await rowsOf(app)
  const paid = settlements.flatMap(({ itemId, date, transactionId }) => {
    const entry = transactions.find(({ id }) => id === transactionId)
    const isNew = entry !== undefined && !before.has(entry.id) && date <= until
    return isNew && promised.every(({ item }) => item.id !== itemId || item) && entry.toAccountId
      ? [{ itemId, date, amount: entry.amount, to: entry.toAccountId, on: entry.date }]
      : []
  })
  const nameOf = (id: string | null) =>
    start.accounts.find(({ account }) => account.id === id)?.account.name ?? ""
  story.push(
    ...start.items
      .filter((state) => !isOwn(state))
      .map(({ item }) => `planned ${item.startsOn} ${nameOf(item.accountId)} ${item.amount / 100}`),
    ...transactions
      .filter(({ id }) => !before.has(id))
      .toSorted((one, two) => one.date.localeCompare(two.date))
      .map(({ date, accountId, toAccountId, amount }) =>
        [date, nameOf(accountId), nameOf(toAccountId), amount / 100].join(" "),
      ),
  )
  const ofLoans = new Set(start.items.filter(isOwn).map(({ item }) => item.id))
  const inOrder = (one: { itemId: string; date: string }, two: typeof one) =>
    `${one.date} ${one.itemId}`.localeCompare(`${two.date} ${two.itemId}`)
  expect(
    paid.filter(({ itemId }) => ofLoans.has(itemId)).toSorted(inOrder),
    "what the days ahead promise",
  ).toEqual(
    promised
      .map(({ item, due, amount, on: day, waits }) => ({
        // What time has settled since was paid on its own day.
        ...{ itemId: item.id, date: due, amount, to: item.toAccountId, on: waits ? day : due },
      }))
      .toSorted(inOrder),
  )
  for (const { id, name, owed, alone } of plans) {
    if (owed === null) {
      count("ahead: nothing pays it")
      continue
    }
    if (alone === null || alone.ends !== "on" || alone.date > last) {
      count("ahead: later")
      continue
    }
    const { date, interest } = alone
    const moved = transactions
      .filter((entry) => entry.date > first && entry.date <= date)
      .reduce(
        (sum, { accountId, toAccountId, amount }) =>
          sum + (toAccountId === id ? amount : accountId === id ? -amount : 0),
        0,
      )
    const sofar = transactions
      .filter((one) => one.date >= first && [one.accountId, one.toAccountId].includes(id))
      .map((one) => `${one.date} ${one.accountId === id ? "-" : ""}${String(one.amount / 100)}`)
    expect(moved, `what ${name} costs until ${date}: ${sofar.join(", ")}`).toBe(owed + interest)
    expect(balances.get(`${id} ${addDays(end, 1)}`), `${name} is gone by ${end}`).toBe(0)
    if (date > first) {
      const onThatDay = transactions.some(
        (entry) => !before.has(entry.id) && entry.toAccountId === id && entry.date === date,
      )
      expect(onThatDay, `${name} is paid off on ${date}`).toBe(true)
    }
    count("ahead: gone")
  }
}

/** One thing after another on the same loan, whatever was said of the date that an entry had paid. */
const pairOf = (one: string | undefined, then: string) =>
  [one ?? "", then].map((what) => what.replace(/, (reopened|skipped)$/, "")).join(" > ")

/** How often each of them is taken. What starts a payment again comes up seldom by itself. */
function weightOf(what: string, loan: ListedAccount | undefined, isWaiting: boolean): number {
  const isEnded = loan?.payment?.stopped === true
  if (what === "start again") return 24
  if (isEnded && /^(borrow|new terms|show)/.test(what)) return 8
  if (isWaiting && /^(new terms|make it)/.test(what)) return 8
  const ends = /^(stop|move its|close|pay all|it went|the loan|delete|another)/
  return ends.test(what) ? 4 : 1
}

/** One household, from its first day to the last promise. */
async function play(draw: Drawn, story: string[], seen: Map<string, number>) {
  const count = (what: string) => seen.set(what, (seen.get(what) ?? 0) + 1)
  const app = await open(draw)
  on(app, today)
  const asked = new Set<string>()
  let old: Done | null = null
  const lastOf = new Map<string, string>()
  const ahead = () => {
    story.push(`time passes from ${app.clock.today}`)
    return livesOn(app, draw, { count, story })
  }
  const all: readonly Step[] = [...draw.first, ...draw.steps]
  for (const [index, step] of all.entries()) {
    on(app, addDays(app.clock.today, step.wait), index)
    if (step.runsJob) await runJob(app)
    const before = await nowIn(app)
    holds(before, asked, "time")
    const loan = before.lists.accounts.find(({ name }) => name === step.loan)
    const [last, earlier] = paymentsIn(before.rows, loan?.id ?? "")
    const isWaiting = last !== undefined && earlier !== undefined && last.startsOn > app.clock.today
    const ways = Object.entries(waysTo(app, step, before)).flatMap((way) =>
      Array.from({ length: weightOf(way[0], loan, isWaiting) }, () => way),
    )
    const wanted = ways.filter(([what]) => step.wants && what.startsWith(step.wants))
    const previous = lastOf.get(step.loan)
    const timesOf = ([what]: (typeof ways)[number]) => seen.get(pairOf(previous, what)) ?? 0
    const least = Math.min(...ways.map(timesOf))
    const fresh = ways.filter((one) => timesOf(one) === least)
    const some = wanted.length > 0 ? wanted : step.isNew ? fresh : ways
    const way = some[step.pick % some.length]
    if (way === undefined) continue
    const [what, does] = way
    const idIn = ({ lists }: Now) => lists.accounts.find(({ name }) => name === step.loan)?.id
    let result: Done
    try {
      result = await does()
    } catch (error) {
      // What the app refuses, such as more than a loan owes.
      if (!(error instanceof AppError)) throw error
      count(`refused: ${what}: ${error.message}`)
      continue
    }
    const after = await nowIn(app)
    const id = idIn(after) ?? idIn(before) ?? ""
    const said = `${what} on ${app.clock.today}`
    story.push(`${said}: ${inWords(after, id)}`)
    if (what === "start again") {
      const [first] = paymentsIn(after.rows, id)
      if (first !== undefined) asked.add(`${id} ${monthOf(first.startsOn)}`)
    }
    holds(after, asked, said)
    const then = after.lists.accounts.find((one) => one.id === id)
    // What it was stopped for has not happened, and what has not gone out is still to come.
    if (/reopened$|^not yet$/.test(what) && then?.closed === false) {
      const [first] = paymentsIn(after.rows, id)
      expect(first?.status, `${said}: goes on`).toBe("active")
    }
    for (const { id: loanId } of before.lists.accounts)
      leavesNoMonthOut(before, after, loanId, what)
    const from = firstTouched(before.rows, after.rows)
    for (const [loanId, { now, ends = [] }] of Object.entries(before.held)) {
      const then = after.held[loanId]
      if (then === undefined) continue
      if (from === null) expect(then, `${said}: what it held`).toEqual({ now, ends })
      // What is known of older months can be worked out back from what somebody sees now.
      else if (what !== "look at it")
        for (const [index, end] of before.months.entries())
          if (end < from) expect(then.ends?.[index], `${said}: on ${end}`).toBe(ends[index])
    }
    count(what)
    if (previous !== undefined) count(pairOf(previous, what))
    if (result.changeId !== null) {
      if (old !== null) await expectTooLate(app, old)
      old = step.undoes ? null : result
      if (step.undoes) {
        await app.undo(result)
        const undone = await nowIn(app)
        expect(plainly(undone.rows), `Undo of ${said}`).toEqual(plainly(before.rows))
        expect(undone.held, `Undo of ${said}`).toEqual(before.held)
        count(`undone: ${what}`)
        story.push("and undone")
      }
    }
    lastOf.set(step.loan, what)
    if (step.looksAhead) await ahead()
  }
  await ahead()
}

it("a payment of a loan does what its page says, whatever happened to it", time, async () => {
  const seen = new Map<string, number>()
  await fc.assert(
    fc.property(drawn, async (draw) => {
      // What was drawn says little, as each step takes one of the things that can be done then.
      const story: string[] = []
      try {
        await play(draw, story, seen)
      } catch (error) {
        throw new Error(story.join("\n"), { cause: error })
      }
    }),
    { numRuns: Math.ceil(cases / 50) },
  )
  if (cases < 60_000) return
  // Each of them came up, and nearly every two that can follow each other: 246 and 248 of the 35
  // times 35 did not in two runs of 1,200 households. Most cannot, such as paying a loan that was just
  // stopped, as that owes nothing, or a change of an entry on a loan that was just added.
  const pairs = [...seen.keys()].filter((what) => what.includes(" > "))
  expect(new Set(pairs.flatMap((pair) => pair.split(" > "))).size).toBe(35)
  expect(pairs.length).toBeGreaterThan(950)
})
