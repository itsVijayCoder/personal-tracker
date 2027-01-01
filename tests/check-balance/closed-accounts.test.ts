import * as fc from "fast-check"
import { expect, it } from "vitest"
import type { AccountInput, EntryInput, ListedAccount } from "../../src/modules/money/domain"
import {
  clearedLoans,
  isLoanPayment,
  openOccurrences,
  payingBack,
} from "../../src/modules/timeline/domain"
import { addDays, type DateKey } from "../../src/shared/date"
import { AppError } from "../../src/shared/errors"
import { newId } from "../../src/shared/id"
import { runJob } from "../card-bills/play"
import {
  accountRow,
  billRow,
  cardRow,
  categoryOf,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  personRow,
  startCategories,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { plannedOnClosed } from "../helpers/on-closed"
import { type MoneyApp, openMoney } from "../memory/money-app"
import { cases, time } from "../properties/check-rows"

/*
 * Accounts are emptied, closed and shown again, while everything that can be planned leaves from them
 * or goes to them: bills, subscriptions, income, transfers, what pays a friend back, a card with its
 * bills, and a loan. After each step nothing that is planned rests on an account that is closed, and
 * that one stays at zero. What is refused for it changes nothing, names the account, and is done once
 * that one is shown.
 */

const today: DateKey = "2026-12-25"
const [bank, old, savings] = [idOf("Main bank"), idOf("Old bank"), idOf("Savings")]
const [card, loan, ravi] = [idOf("Everyday card"), idOf("Bike loan"), idOf("Ravi")]
const closing = ["Old bank", "Savings"] as const
const food = categoryOf("Food").id
const salary = categoryOf("Salary").id

const kinds = {
  bill: { entryKind: "out", label: "bill", categoryId: food },
  subscription: { entryKind: "out", label: "subscription", categoryId: food },
  income: { entryKind: "in", label: "income", categoryId: salary },
  "transfer out": { entryKind: "move", label: "move", toAccountId: bank },
  "transfer in": { entryKind: "move", label: "move", accountId: bank },
  "to a friend": { entryKind: "move", label: "move", toAccountId: ravi, since: 1 },
  "from a friend": { entryKind: "move", label: "move", accountId: ravi, since: 1 },
} as const
const side = fc.constantFrom(old, old, savings)
const planned = fc.record({
  kind: fc.constantFrom(...(Object.keys(kinds) as (keyof typeof kinds)[])),
  ...{ side, in: fc.integer({ min: -40, max: 20 }), amount: fc.constantFrom(100_00, 500_00) },
  rule: fc.constantFrom("week", "month", "once"),
})
const step = fc.record({
  wait: fc.constantFrom(0, 0, 0, 0, 0, 1, 3, 12, 35),
  ...{ name: fc.constantFrom(closing[0], closing[0], closing[1]), pick: fc.nat(9_999) },
  ...{ which: fc.nat(5), amount: fc.constantFrom(100_00, 500_00, 900_00) },
  undoes: fc.constantFrom(false, false, true),
})
type Step = (typeof step extends fc.Arbitrary<infer T> ? T : never) & { wants?: string }
/** What takes the last thing off an account, which is closed then, and what brings it back. */
const begins = fc
  .record({
    first: fc.constantFrom(
      ...["end what", "another account", "another payer of Bike", "another payer of Every"],
      ...["stop", "close Bike", "close Every"],
    ),
    steps: fc.array(step, { minLength: 4, maxLength: 4 }),
  })
  .map(({ first, steps }) =>
    [first, "empty it", "close it", "undo"].flatMap((wants, index): Step[] => {
      const [one, name] = [steps[index], steps[0]?.name]
      return one && name ? [{ ...one, name, wants, wait: 0, undoes: false }] : []
    }),
  )
/** What ends the later of two plans with Ravi, which comes back with nothing left to pay. */
const plansEnd = fc.array(step, { minLength: 6, maxLength: 6 }).map((steps) =>
  (
    [
      ["get money from Ravi", "Savings", 0, 500_00],
      ["end what", "Savings", 0, 100_00],
      ["close it", "Savings", 0, 100_00],
      ["another amount from Ravi", "Old bank", 0, 100_00],
      ["undo", "Old bank", 2, 100_00],
      ["end what", "Old bank", 0, 100_00],
    ] as const
  ).flatMap(([wants, name, which, amount], index): Step[] => {
    const one = steps[index]
    return one ? [{ ...one, name, wants, which, amount, wait: 0, undoes: false }] : []
  }),
)
const drawn = fc.record({
  items: fc.array(planned, { minLength: 1, maxLength: 4 }),
  card: fc.record({
    paidBy: fc.constantFrom(old, savings, bank),
    owed: fc.constantFrom(0, 900_00),
  }),
  loan: fc.record({
    paidBy: fc.constantFrom(old, savings, bank),
    owed: fc.constantFrom(0, 900_00),
  }),
  ravi: fc.constantFrom(-600_00, 0, 600_00),
  first: fc.option(begins, { freq: 2, nil: [] }),
  plans: fc.oneof({ weight: 4, arbitrary: fc.constant(null) }, { weight: 1, arbitrary: plansEnd }),
  steps: fc.array(step, { minLength: 8, maxLength: 20, size: "max" }),
})
type Drawn = typeof drawn extends fc.Arbitrary<infer T> ? T : never

/** Two plans with Ravi and nothing else, so that the later one can lose its account. */
const withPlans = (draw: Drawn): Drawn =>
  draw.plans === null
    ? draw
    : {
        ...{ ...draw, items: [], first: draw.plans, ravi: 0 },
        ...{ card: { ...draw.card, paidBy: bank }, loan: { ...draw.loan, paidBy: bank } },
      }

const open = (draw: Drawn) =>
  openMoney({
    accountTypes: startTypes,
    categories: startCategories,
    accounts: [
      accountRow("Main bank"),
      accountRow("Old bank", { position: 1 }),
      accountRow("Savings", { position: 2, typeId: typeOf("Savings").id }),
      cardRow("Everyday card", { position: 3, paidFromId: draw.card.paidBy }),
      accountRow("Bike loan", { position: 4, typeId: typeOf("Loan").id }),
      personRow("Ravi"),
    ],
    balanceChecks: [
      checkRow("Main bank", 9_00_000_00),
      ...[checkRow("Old bank", 0), checkRow("Savings", 0), checkRow("Ravi", draw.ravi)],
      ...[checkRow("Everyday card", -draw.card.owed), checkRow("Bike loan", -draw.loan.owed)],
    ],
    cardStatements:
      draw.card.owed === 0
        ? []
        : [billRow("Everyday card", { amount: draw.card.owed, reopened: true })],
    // So that each of them was used.
    transactions: [old, savings, card, loan].map((accountId, index) =>
      entryRow(`Long ago ${String(index)}`, {
        ...{ kind: "move", accountId, toAccountId: bank, date: "2026-11-02", categoryId: null },
      }),
    ),
    items: [
      ...draw.items.flatMap(({ kind, side: own, in: days, amount, rule }, index) => {
        const isPlan = kind.endsWith("friend")
        // Nothing more is planned with a friend than is open.
        if (isPlan && (draw.ravi === 0 || draw.ravi > 0 !== (kind === "from a friend"))) return []
        const startsOn = addDays(today, isPlan ? Math.abs(days) + 1 : days)
        return itemRow(`${kind} ${String(index)}`, {
          ...{ accountId: own, startsOn, amount: isPlan ? 2 * amount : amount },
          ...(/ in$|from/.test(kind) && { toAccountId: own }),
          ...kinds[kind],
          rule:
            isPlan || rule === "once"
              ? { repeats: "once" }
              : rule === "week"
                ? { repeats: "week", every: 1 }
                : { repeats: "month", every: 1, day: Number(startsOn.slice(8)) },
        })
      }),
      ...(draw.plans === null ? [] : ([old, savings] as const)).map((accountId, index) =>
        itemRow(`Plan ${String(index + 1)}`, {
          ...{ ...kinds["to a friend"], accountId, since: index + 1, amount: 200_00 },
          ...{ rule: { repeats: "once" }, startsOn: addDays(today, 5 * (index + 1)) },
        }),
      ),
      itemRow("Bike loan", {
        ...{ entryKind: "move", label: "loan", accountId: draw.loan.paidBy, toAccountId: loan },
        ...{ startsOn: "2027-01-05", rateBps: 0 },
      }),
    ],
  })

interface Done {
  changeId: string | null
}
type Ways = Record<string, () => Promise<Done>>

const formOf = (account: ListedAccount, paidFromId: string): AccountInput => {
  const { id, version, name, typeId, behaviour, colour, counts, limit, payment } = account
  return {
    ...{ id, version, name, typeId, behaviour, colour, opening: null },
    details: {
      counts,
      ...(account.card && { ...account.card, limit, paidFromId }),
      ...(account.loan &&
        payment && {
          ...{ rateBps: account.loan.rateBps, paymentDay: account.loan.paymentDay },
          ...{ payment: payment.amount, paidFromId },
        }),
    },
  }
}

/** Everything that can be done now to one of these accounts, and to what rests on it. */
async function waysTo(
  app: MoneyApp,
  { name, which, amount }: Step,
  done: readonly Done[],
): Promise<Ways> {
  const [{ accounts, people }, snapshot] = [await app.lists(), await app.snapshot()]
  const [items, entries, settlements] = await Promise.all([
    ...([app.rows("items"), app.rows("transactions"), app.rows("settlements")] as const),
  ])
  const ways: Ways = {}
  const find = (is: string) => {
    const found = accounts.find((one) => one.name === is)
    if (found === undefined) throw new Error(`${is} is gone`)
    return found
  }
  const own = find(name)
  const other = accounts.find((one) => one.id === (which % 3 === 0 ? old : bank) && !one.closed)
  const payer = other === undefined || other.id === own.id ? bank : other.id
  const enter = (entry: Pick<EntryInput, "accountId" | "toAccountId" | "amount">): EntryInput => ({
    ...{ id: newId(), version: 0, kind: "move", note: "", date: app.clock.today },
    ...{ categoryId: null, beforeCheck: false, toBeforeCheck: false, ...entry },
  })
  const notFor = items.map(({ id }) => id)
  const close = ({ id, version }: ListedAccount) =>
    app.closeAccount({ id, version, insteadId: null })
  const pick = <T>(all: readonly T[]): T | undefined => all[which % (all.length || 1)]
  const rests = ({ accountId, toAccountId }: { accountId: string; toAccountId: string | null }) =>
    accountId === own.id || toAccountId === own.id

  const before = done.at(-1 - (which % 3))
  if (before !== undefined) ways["undo something older"] = () => app.undo(before)
  if (own.closed) ways["show it"] = () => app.reopenAccount(own)
  else if (own.balance === 0) {
    if (own.stops.length === 0 || which === 0) ways["close it"] = () => close(own)
  } else {
    const [from, to] = own.balance > 0 ? [own.id, bank] : [bank, own.id]
    const all = enter({ accountId: from, toAccountId: to, amount: Math.abs(own.balance) })
    ways["empty it"] = () => app.saveEntry({ ...all, notFor })
  }

  // What is planned on it.
  const resting = snapshot.items.filter(({ item }) => rests(item))
  const item = pick(
    resting.filter(
      (state) =>
        !isLoanPayment(state.item) &&
        openOccurrences(state, snapshot.today, addDays(snapshot.today, 40)).length > 0,
    ),
  )
  const row = items.find(({ id }) => id === item?.item.id)
  if (item !== undefined && row !== undefined) {
    ways["end what is planned"] = () => app.endItem({ id: row.id, version: row.version })
    const [next] = openOccurrences(item, snapshot.today, addDays(snapshot.today, 40))
    const { id, version, entryKind, label, accountId, toAccountId, categoryId, rule } = row
    const moved = (is: string | null) => (is === own.id ? bank : is)
    const sides = { accountId: moved(accountId) ?? bank, toAccountId: moved(toAccountId) }
    if (next !== undefined) {
      const isSame = sides.accountId === sides.toAccountId
      if (label !== "loan" && !isSame)
        ways["another account for what is planned"] = () =>
          app.saveItem({
            ...{ id, version, entryKind, label, categoryId, rule, name: row.name, ...sides },
            ...{ goalId: null, startsOn: next.due < today ? snapshot.today : next.due },
            ...{ isMainIncome: false, trialEnds: null, tracksUse: false, cancelUrl: null },
          })
      if (row.since === null) {
        const date = { itemId: id, date: next.due }
        const entry = { ...enter({ ...sides, amount }), kind: entryKind, categoryId }
        if (!isSame)
          ways["pay a date from elsewhere"] = () => app.settle({ ...date, result: "paid", entry })
        ways["skip a date"] = () => app.settle({ ...date, result: "skipped" })
      }
    }
  }
  // What was settled of something that rests on it, also when that is over.
  const ofOwn = new Set(items.filter(rests).map(({ id }) => id))
  const settled = pick(
    settlements
      .filter(({ itemId, result }) => ofOwn.has(itemId) && result !== "reopened")
      .toSorted((one, two) => two.date.localeCompare(one.date)),
  )
  if (settled !== undefined) {
    const { itemId, date, transactionId } = settled
    const entry = entries.find(({ id }) => id === transactionId)
    if (entry === undefined || entry.assumed)
      ways["it has not gone out"] = () => app.settle({ itemId, date, result: "reopened" })
    else
      ways["delete what paid it"] = () =>
        app.removeEntry({ id: entry.id, version: entry.version, bill: "reopened" })
  }

  // The card and the loan that it can pay.
  const [ofCard, ofLoan] = [find("Everyday card"), find("Bike loan")]
  for (const one of [ofCard, ofLoan]) {
    if (one.closed) ways[`show ${one.name}`] = () => app.reopenAccount(one)
    else {
      ways[`another payer of ${one.name}`] = () => app.saveAccount(formOf(one, payer))
      if (one.balance === 0) ways[`close ${one.name}`] = () => close(one)
      const all = { accountId: bank, toAccountId: one.id, amount: -one.balance }
      if (one.balance < 0)
        ways[`pay all of ${one.name}`] = () => app.saveEntry({ ...enter(all), notFor })
    }
  }
  const cleared = clearedLoans(snapshot).find(({ id }) => id === loan)
  if (cleared !== undefined)
    ways["stop the payment"] = () =>
      app.endLoanPayment({ loanId: loan, amount: cleared.amount, to: null })
  if (!ofLoan.closed)
    ways.borrow = () =>
      app.saveEntry({ ...enter({ accountId: loan, toAccountId: bank, amount }), notFor })
  const paid = pick(
    entries.filter((one) => [card, loan].includes(one.toAccountId ?? "") && one.itemId === null),
  )
  if (paid !== undefined)
    ways["delete what paid the card or the loan"] = () =>
      app.removeEntry({ id: paid.id, version: paid.version })

  // Ravi. With less open between you, a later plan has nothing left to pay, and with more it has.
  const balance = people.find(({ id }) => id === ravi)?.balance ?? 0
  for (const [what, accountId, toAccountId] of [
    ["get money from Ravi", ravi, bank],
    ["give Ravi money", bank, ravi],
  ] as const)
    ways[what] = () => app.saveEntry({ ...enter({ accountId, toAccountId, amount }), notFor })
  const borrowed = entries.find((one) => one.accountId === ravi && one.itemId === null)
  if (borrowed !== undefined) {
    const { id, version, date } = borrowed
    const typed = { ...enter({ accountId: ravi, toAccountId: bank, amount }), id, version, date }
    ways["another amount from Ravi"] = () => app.saveEntry({ ...typed, notFor })
  }
  if (balance !== 0) {
    const ends = payingBack(snapshot, { id: ravi, balance }).map(({ item: one, due }) => ({
      ...{ itemId: one.id, due, amount: one.amount },
    }))
    const input = { id: newId(), personId: ravi, balance, categoryId: balance > 0 ? food : salary }
    ways["even with Ravi"] = () => app.settlePerson({ ...input, ends })
  }
  return ways
}

/** How often each of them is taken, so that accounts are closed, and then something comes back. */
function weightOf(what: string, isClosed: boolean): number {
  // By then something that was done before would come back to it.
  if (isClosed && /^(undo|show (Everyday|Bike)|it has not|delete what paid it)/.test(what))
    return 24
  if (/^(close it|stop)/.test(what)) return 12
  if (/^(undo|empty|end what|it has not|delete what paid it)/.test(what)) return 6
  return /^(another|show (Everyday|Bike)|pay a date)/.test(what) ? 3 : 1
}

const tables = [
  ...(["accounts", "balanceChecks", "cardStatements", "items", "settings"] as const),
  ...(["settlements", "transactions"] as const),
]
const rowsOf = async (app: MoneyApp) =>
  JSON.stringify(await Promise.all(tables.map((table) => app.rows(table))))

async function holds(app: MoneyApp, what: string) {
  expect(await plannedOnClosed(app), what).toEqual([])
  const { accounts } = await app.lists()
  const left = accounts.filter(({ closed, balance }) => closed && balance !== 0)
  expect(
    left.map(({ name, balance }) => [name, balance]),
    `${what}: closed`,
  ).toEqual([])
}

async function play(draw: Drawn, story: string[], count: (what: string) => void) {
  const app = await open(draw)
  app.clock.today = today
  const done: Done[] = []
  /** Does it, or shows first whatever it asks for. Null when it is refused for something else. */
  const doIt = async (what: string, does: () => Promise<Done>): Promise<Done | null> => {
    for (let turn = 0; turn < 6; turn++) {
      const before = await rowsOf(app)
      try {
        const result = await does()
        if (turn > 0) count("done once it is shown")
        return result
      } catch (error) {
        if (!(error instanceof AppError)) throw error
        expect(await rowsOf(app), `${what}: refused, and something was stored`).toBe(before)
        story.push(`${what}: ${error.message}`)
        const { accounts } = await app.lists()
        const isNamed = ({ name }: ListedAccount) => error.message.includes(name)
        if (!error.message.endsWith("Show that one first.")) {
          count(turn > 0 ? "refused for more" : `refused: ${what}`)
          return null
        }
        count(`waits for an account: ${what}`)
        // The name of what is planned can be the one of a loan that is closed too.
        const all = accounts.filter((one) => one.closed && isNamed(one))
        const one = all.find(({ name }) => name !== "Bike loan" && name !== "Everyday card")
        const first = one ?? all[0]
        if (first === undefined) throw new Error(`names no closed account: ${error.message}`)
        await app.reopenAccount(first)
        await holds(app, `${first.name} is shown`)
      }
    }
    throw new Error(`${what}: it never comes to an end`)
  }
  const all: readonly Step[] = [...draw.first, ...draw.steps]
  for (const [index, one] of all.entries()) {
    app.clock.today = addDays(app.clock.today, one.wait)
    app.clock.now = Date.parse(`${app.clock.today}T06:30:00Z`) + index * 60_000
    if (one.wait > 0) done.length = 0
    await runJob(app)
    await holds(app, `time, ${app.clock.today}`)
    const can = await waysTo(app, one, done)
    const ways = Object.entries(can).flatMap((way) =>
      Array.from({ length: weightOf(way[0], "show it" in can) }, () => way),
    )
    const wanted = ways.filter(([what]) => one.wants && what.startsWith(one.wants))
    const some = wanted.length > 0 ? wanted : one.wants ? [] : ways
    const way = some[one.pick % some.length]
    if (way === undefined) continue
    const what = way[0]
    const result = await doIt(what, way[1])
    story.push(`${app.clock.today} ${one.name}: ${what}${result === null ? " (refused)" : ""}`)
    await holds(app, what)
    if (result === null) continue
    count(what)
    if (what === "undo something older") done.length = 0
    else if (result.changeId !== null) {
      if (one.undoes) {
        await doIt(`Undo of ${what}`, () => app.undo(result))
        await holds(app, `Undo of ${what}`)
      } else done.push(result)
    }
  }
}

it("nothing that is planned rests on an account that is closed", time, async ({ annotate }) => {
  const seen = new Map<string, number>()
  const count = (what: string) => seen.set(what, (seen.get(what) ?? 0) + 1)
  await fc.assert(
    fc.property(drawn, async (draw) => {
      const story: string[] = []
      try {
        await play(withPlans(draw), story, count)
      } catch (error) {
        throw new Error(story.join("\n"), { cause: error })
      }
    }),
    { numRuns: Math.ceil(cases / 20) },
  )
  await annotate(JSON.stringify(Object.fromEntries([...seen].sort())))
  if (cases < 60_000) return
  // Each way to bring something back to an account that is closed, and that it came back after all.
  const often = [
    ...["undo something older", "delete what paid it", "it has not gone out"],
    ...["show Bike loan", "show Everyday card"],
  ].map((what) => `waits for an account: ${what}`)
  expect([...often, "done once it is shown"].filter((what) => !seen.has(what))).toEqual([])
})
