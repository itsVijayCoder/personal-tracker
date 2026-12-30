import * as fc from "fast-check"
import { moneyContracts, type StoredGoal } from "../../src/modules/money/domain"
import { decisionContracts, findCards } from "../../src/modules/decisions/domain"
import {
  clearedLoans,
  debtOf,
  nextToPay,
  payingBack,
  planFor,
  safeToSpend,
  timelineContracts,
} from "../../src/modules/timeline/domain"
import { addDays, type DateKey } from "../../src/shared/date"
import { AppError } from "../../src/shared/errors"
import { newId } from "../../src/shared/id"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  goalRow,
  idOf,
  itemRow,
  personRow,
  startCategories,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { checkFor } from "../helpers/check-balance"
import { type MoneyApp, openMoney } from "../memory/money-app"
import type { Start } from "../memory/world"
import { plainGoals } from "./plain-goals"

/* Households with savings and goals, and somebody who does anything that a screen lets them do. */

export const today: DateKey = "2026-12-25"
const accountIds = ["Main bank", "Cash", "Savings", "Deposit", "Everyday card", "Ravi"].map(idOf)
const [bank = "", cash = "", savings = "", deposit = "", card = "", person = ""] = accountIds
const loan = idOf("Bike loan")
const oldLoan = idOf("Old loan")
const food = categoryOf("Food").id
const salary = categoryOf("Salary").id

const place = fc.nat(11)
/** In rupees, and often the same, so that things come out even. */
const some = fc.oneof(
  { weight: 3, arbitrary: fc.integer({ min: 1, max: 8 }).map((one) => one * 500) },
  fc.integer({ min: 1, max: 5_000 }),
)
/** Where money goes. Null is the world outside. Most of it touches what is set aside. */
type Way = readonly [string | null, string | null]
const ways = fc.constantFrom<Way>(
  ...([[bank, savings] as const, [bank, savings] as const, [bank, deposit] as const] as const),
  ...([[savings, bank] as const, [savings, bank] as const, [deposit, cash] as const] as const),
  ...([[savings, null] as const, [deposit, null] as const, [null, savings] as const] as const),
  ...([[savings, deposit] as const, [savings, card] as const, [bank, card] as const] as const),
  ...([[bank, null] as const, [card, null] as const, [savings, person] as const] as const),
  ...([[person, deposit] as const, [bank, cash] as const] as const),
  ...([[bank, person] as const, [person, bank] as const] as const),
  ...([[bank, loan] as const, [savings, loan] as const] as const),
)
/** Small shares of the question go to one goal after the other. */
const answer = fc.record({
  says: fc.constantFrom("right", "right", "right", "nothing", "wrong"),
  shares: fc.array(fc.nat(100), { minLength: 4, maxLength: 4 }),
})
const typed = fc.record({ way: ways, amount: some, back: fc.nat(9), goal: place, held: fc.nat(5) })

const act = fc.oneof(
  { weight: 5, arbitrary: fc.record({ do: fc.constant("add"), typed }) },
  {
    weight: 5,
    arbitrary: fc.record({ do: fc.constant("edit"), which: place, typed, keep: place }),
  },
  { weight: 4, arbitrary: fc.record({ do: fc.constant("remove"), which: place }) },
  {
    weight: 4,
    arbitrary: fc.record({
      do: fc.constant("check"),
      who: fc.constantFrom(savings, savings, deposit, bank, card),
      off: fc.integer({ min: -4_000, max: 1_500 }),
    }),
  },
  { weight: 2, arbitrary: fc.record({ do: fc.constant("settle"), which: place, how: fc.nat(3) }) },
  {
    weight: 4,
    arbitrary: fc.record({ do: fc.constant("real"), which: place, amount: some, back: fc.nat(3) }),
  },
  {
    weight: 5,
    arbitrary: fc.record({
      do: fc.constant("too much"),
      which: place,
      more: fc.integer({ min: 1, max: 300 }),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      do: fc.constant("type"),
      who: fc.constantFrom(savings, deposit, deposit, cash),
    }),
  },
  { weight: 1, arbitrary: fc.record({ do: fc.constant("close"), who: fc.constantFrom(deposit) }) },
  {
    weight: 2,
    arbitrary: fc.record({ do: fc.constant("goal"), part: fc.nat(120), of: place, is: fc.nat(2) }),
  },
  { weight: 3, arbitrary: fc.record({ do: fc.constant("end"), which: place }) },
  {
    weight: 5,
    arbitrary: fc.record({
      ...{ do: fc.constant("give"), which: place, to: place },
      // Often what it holds already, which says something of a goal that is short.
      part: fc.oneof({ weight: 3, arbitrary: fc.nat(120) }, fc.constant(1)),
    }),
  },
  { weight: 3, arbitrary: fc.record({ do: fc.constant("even") }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant("plan"), extra: some }) },
  {
    weight: 3,
    arbitrary: fc.record({ do: fc.constant("answer"), which: fc.nat(3), yes: fc.boolean() }),
  },
  { weight: 4, arbitrary: fc.record({ do: fc.constant("clear"), moves: fc.nat(2) }) },
  {
    weight: 2,
    arbitrary: fc.record({
      ...{ do: fc.constant("loan"), part: fc.integer({ min: 1, max: 100 }), to: fc.nat(3) },
      from: fc.constantFrom(bank, savings),
    }),
  },
  { weight: 3, arbitrary: fc.record({ do: fc.constant("undo"), which: fc.nat(3) }) },
)
export type Act = typeof act extends fc.Arbitrary<infer T> ? T : never

const step = fc.oneof(
  {
    weight: 12,
    arbitrary: fc.record({
      step: fc.constant("one"),
      act,
      answer,
      undone: fc.boolean(),
      then: answer,
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      ...{ step: fc.constant("two"), acts: fc.tuple(act, act), answers: fc.tuple(answer, answer) },
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({ step: fc.constant("days"), days: fc.integer({ min: 1, max: 9 }) }),
  },
)

const drawn = fc.record({
  holds: fc.record({
    ...{ bank: some, savings: some, deposit: fc.oneof(fc.constant(0), some) },
    ...{ card: fc.integer({ min: 0, max: 40 }).map((one) => one * 100), paidBy: fc.nat(1) },
  }),
  goals: fc.array(fc.record({ part: fc.nat(100), ended: fc.nat(5) }), { maxLength: 4 }),
  plans: fc.array(
    fc.record({ way: ways, amount: some, in: fc.integer({ min: 0, max: 12 }), goal: fc.nat(3) }),
    { maxLength: 4 },
  ),
  loan: fc.record({
    // One that is paid off already asks what to do with its payment.
    owed: fc.oneof({ weight: 2, arbitrary: some }, fc.constant(0)),
    ...{ pays: some, from: fc.constantFrom(bank, bank, savings) },
  }),
  ravi: fc.oneof(
    fc.constant(0),
    some,
    some.map((one) => 0 - one),
  ),
  typeOfDeposit: fc.nat(3),
  steps: fc.array(step, { minLength: 3, maxLength: 9 }),
})
type Drawn = typeof drawn extends fc.Arbitrary<infer T> ? T : never

const sides = ([from, to]: Way) =>
  ({
    kind: from === null ? "in" : to === null ? "out" : "move",
    accountId: from ?? to ?? "",
    toAccountId: from === null || to === null ? null : to,
    categoryId: from === null ? salary : to === null ? food : null,
  }) as const

function startOf({ holds, goals, plans, loan: owing, ravi, typeOfDeposit }: Drawn): Start {
  const kindOfDeposit = typeOf(typeOfDeposit === 0 ? "Wallet" : "Investment").id
  let free = holds.savings + (typeOfDeposit === 0 ? 0 : holds.deposit)
  const rows = goals.map(({ part, ended }, index): StoredGoal => {
    const opening = Math.floor((free * part) / 100)
    if (ended !== 0) free -= opening
    return goalRow(`Goal ${String(index)}`, {
      ...{ opening: opening * 100, status: ended === 0 ? "ended" : "active", position: index },
    })
  })
  return {
    accountTypes: startTypes,
    categories: startCategories,
    accounts: [
      accountRow("Main bank"),
      accountRow("Cash", { position: 1, typeId: typeOf("Cash").id }),
      accountRow("Savings", { position: 2, typeId: typeOf("Savings").id }),
      accountRow("Deposit", { position: 3, typeId: kindOfDeposit }),
      cardRow("Everyday card", { position: 4, paidFromId: holds.paidBy === 0 ? bank : savings }),
      personRow("Ravi"),
      accountRow("Bike loan", { position: 5, typeId: typeOf("Loan").id }),
      accountRow("Old loan", { position: 6, typeId: typeOf("Loan").id }),
    ],
    balanceChecks: [
      checkRow("Main bank", holds.bank * 100, { date: "2026-12-10" }),
      checkRow("Cash", 500_00, { date: "2026-12-10" }),
      checkRow("Savings", holds.savings * 100, { date: "2026-12-14" }),
      checkRow("Deposit", holds.deposit * 100, { date: "2026-12-14" }),
      checkRow("Everyday card", 0 - holds.card * 100, { date: "2026-12-10" }),
      checkRow("Ravi", ravi * 100, { date: "2026-12-10" }),
      checkRow("Bike loan", 0 - owing.owed * 1_000, { date: "2026-12-10" }),
      checkRow("Old loan", -40_000_00, { date: "2026-12-10" }),
    ],
    goals: rows,
    items: [
      ...plans.map(({ way, amount, in: days, goal }, index) => {
        const { kind: entryKind, ...where } = sides(way)
        return itemRow(`Plan ${String(index)}`, {
          ...{ entryKind, ...where, amount: amount * 100, startsOn: addDays(today, days) },
          ...{ rule: { repeats: "week", every: 1 }, goalId: rows[goal]?.id ?? null },
          label: entryKind === "move" ? "move" : entryKind === "in" ? "income" : "bill",
        })
      }),
      itemRow("Bike payment", {
        ...{ entryKind: "move", label: "loan", accountId: owing.from, toAccountId: loan },
        ...{ seriesId: loan, amount: owing.pays * 100, rateBps: 1_200, startsOn: "2026-12-28" },
        ...{ rule: { repeats: "month", every: 1, day: 28 }, categoryId: null },
      }),
      itemRow("Old payment", {
        ...{ entryKind: "move", label: "loan", accountId: bank, toAccountId: oldLoan },
        ...{ seriesId: oldLoan, amount: 700_00, rateBps: 900, startsOn: "2027-01-07" },
        ...{ rule: { repeats: "month", every: 1, day: 7 }, categoryId: null },
      }),
    ],
  }
}
export const anyHousehold = drawn.map(({ steps, ...rest }) => ({
  start: startOf({ steps, ...rest }),
  steps,
}))

/** What somebody says when they are asked which goals it came from. */
export type FromGoals = { goalId: string; amount: number }[]
interface Sent {
  changeId: string | null
}
/** Sends the same thing each time, with or without an answer. */
export type Send = (fromGoals?: FromGoals) => Promise<Sent>

const pick = <T>(all: readonly T[], index: number): T | undefined => all[index % (all.length || 1)]

export interface Asks {
  over: number
  goals: { id: string; name: string; holds: number }[]
}
export const questionIn = (error: unknown): Asks | null =>
  error instanceof AppError && error.code === "goals"
    ? {
        over: Number(error.detail?.over),
        goals: JSON.parse(error.detail?.goals ?? "[]") as Asks["goals"],
      }
    : null

/** Splits what is too much among the goals, each no more than it holds. */
export function share({ over, goals }: Asks, shares: readonly number[]): FromGoals {
  const parts = goals.map(({ id, holds }, index) => ({
    ...{ goalId: id, holds },
    amount: Math.floor((Math.min(holds, over) * (shares[index] ?? 0)) / 100),
  }))
  let rest = over
  for (const part of parts) {
    part.amount = Math.min(part.amount, rest)
    rest -= part.amount
  }
  for (const part of parts) {
    const more = Math.min(part.holds - part.amount, rest)
    part.amount += more
    rest -= more
  }
  return parts.flatMap(({ goalId, amount }) => (amount > 0 ? [{ goalId, amount }] : []))
}

/** Codes of what a screen says no to. Anything else is a mistake. */
export const isRefusal = (error: unknown) =>
  error instanceof AppError && ["rule", "conflict", "not_found"].includes(error.code)

/** Sends it again as the browser does, until it is stored, refused or asked about for good. */
export async function untilStored(send: Send, shares: readonly number[]): Promise<Sent | null> {
  let answer: FromGoals | undefined
  for (let turn = 0; turn < 8; turn++) {
    try {
      return await send(answer)
    } catch (error) {
      const asks = questionIn(error)
      if (asks !== null) answer = share(asks, shares)
      else if (isRefusal(error)) return null
      else if (!(error instanceof AppError && error.code === "busy")) throw error
    }
  }
  throw new Error("it never came to an end")
}

interface Doing {
  send: Send
  about: string
  /** The card on Home that it answers. */
  answered?: string
  /** What somebody says that goals hold, by their ids. */
  says?: Record<string, number>
}
/** What a screen would send for something, or null when there is nothing to do it with. */
export async function sendFor(
  app: MoneyApp,
  one: Act,
  done: readonly string[],
): Promise<Doing | null> {
  const as = (send: Send) => ({ send, about: one.do })
  const lists = await app.lists()
  const open = lists.goals.filter(({ ended }) => !ended)
  const entries = (await app.rows("transactions")).toSorted((a, b) => (a.id < b.id ? -1 : 1))
  const day = (back: number) => addDays(app.clock.today, -back)
  const goalOf = (index: number) => open[index]?.id ?? null
  switch (one.do) {
    case "add": {
      const { way, amount, back, goal, held } = one.typed
      const input = {
        ...{ id: newId(), version: 0, ...sides(way), amount: amount * 100, date: day(back) },
        ...{ note: "", goalId: goalOf(goal), beforeCheck: held === 0, toBeforeCheck: held === 1 },
      }
      return as((fromGoals) => app.saveEntry({ ...input, ...(fromGoals && { fromGoals }) }))
    }
    case "edit": {
      const row = pick(entries, one.which)
      if (row === undefined) return null
      const { way, amount, back, goal } = one.typed
      const { id, version, kind, accountId, toAccountId, categoryId, note, goalId } = row
      const input = {
        ...{ id, version, note, beforeCheck: row.beforeCheck, toBeforeCheck: row.toBeforeCheck },
        ...(one.keep % 2 === 0 ? { kind, accountId, toAccountId, categoryId } : sides(way)),
        amount: one.keep % 3 === 0 ? row.amount : amount * 100,
        date: one.keep % 4 === 0 ? row.date : day(back),
        goalId: one.keep % 5 === 0 ? goalOf(goal) : goalId,
        ...(row.itemId !== null && { bill: "skipped" as const }),
      }
      return as((fromGoals) => app.saveEntry({ ...input, ...(fromGoals && { fromGoals }) }))
    }
    case "remove": {
      const row = pick(entries, one.which)
      if (row === undefined) return null
      const input = {
        ...{ id: row.id, version: row.version },
        ...(row.itemId !== null && { bill: "skipped" as const }),
      }
      return as((fromGoals) => app.removeEntry({ ...input, ...(fromGoals && { fromGoals }) }))
    }
    case "check": {
      const account = lists.accounts.find(({ id }) => id === one.who)
      if (account === undefined) return null
      const about = { accountId: one.who, amount: account.balance + one.off * 100 }
      const input = checkFor(await app.snapshot(), about)
      return as((fromGoals) => app.checkBalance({ ...input, ...(fromGoals && { fromGoals }) }))
    }
    case "settle": {
      const states = (await app.snapshot()).items
      const item = pick(states, one.which)?.item
      if (item === undefined) return null
      const dates = (await app.rows("settlements")).filter(({ itemId }) => itemId === item.id)
      const date = one.how === 3 ? item.startsOn : (dates.at(-1)?.date ?? item.startsOn)
      const result = (["paid", "skipped", "reopened"] as const)[one.how % 3] ?? "paid"
      return as((fromGoals) =>
        app.settle({ itemId: item.id, date, result, ...(fromGoals && { fromGoals }) }),
      )
    }
    // More is paid for a goal than it holds.
    case "too much": {
      const goal = pick(open, one.which)
      if (goal === undefined) return null
      const input = {
        ...{ id: newId(), version: 0, ...sides([savings, null]), note: "", goalId: goal.id },
        ...{ amount: goal.holds + one.more * 100, date: app.clock.today },
        ...{ beforeCheck: false, toBeforeCheck: false },
      }
      return as((fromGoals) => app.saveEntry({ ...input, ...(fromGoals && { fromGoals }) }))
    }
    // Somebody enters what was really paid, for something that was only assumed.
    case "real": {
      const row = pick(
        entries.filter(({ assumed, itemId }) => assumed && itemId !== null),
        one.which,
      )
      const settled = (await app.rows("settlements")).find((it) => it.transactionId === row?.id)
      if (row === undefined || settled === undefined) return null
      const { kind, accountId, toAccountId, categoryId, goalId } = row
      const entry = {
        ...{ id: newId(), version: 0, kind, accountId, toAccountId, categoryId, goalId },
        ...{ amount: one.amount * 100, date: day(one.back), note: "" },
        ...{ beforeCheck: false, toBeforeCheck: false },
      }
      const input = { itemId: settled.itemId, date: settled.date, result: "paid" as const, entry }
      return as((fromGoals) => app.settle({ ...input, ...(fromGoals && { fromGoals }) }))
    }
    case "type": {
      const account = lists.accounts.find(({ id }) => id === one.who)
      if (account === undefined) return null
      const type = typeOf(account.behaviour === "aside" ? "Wallet" : "Investment")
      const { id, version, name, colour, counts } = account
      const input = {
        ...{ id, version, name, colour, typeId: type.id, behaviour: type.behaviour, opening: null },
        details: { counts },
      }
      return as((fromGoals) => app.saveAccount({ ...input, ...(fromGoals && { fromGoals }) }))
    }
    case "close": {
      const account = lists.accounts.find(({ id }) => id === one.who)
      if (account === undefined) return null
      const { id, version } = account
      return as((fromGoals) =>
        account.closed
          ? app.reopenAccount({ id, version })
          : app.closeAccount({ id, version, insteadId: null, ...(fromGoals && { fromGoals }) }),
      )
    }
    case "goal": {
      const name = `Goal ${newId().slice(0, 8)}`
      const opening = Math.floor((lists.setAside.free * one.part) / 100)
      const goal = pick(lists.goals, one.of)
      const fresh = { id: newId(), version: 0, name, target: 1_000_00, monthly: null, opening }
      const input =
        one.is === 0 && goal !== undefined
          ? { id: goal.id, version: goal.version, name, target: 2_000_00, monthly: 100_00 }
          : fresh
      return as(() => app.saveGoal(input))
    }
    case "end": {
      const goal = pick(lists.goals, one.which)
      if (goal === undefined) return null
      const about = { id: goal.id, version: goal.version }
      return as((fromGoals) =>
        goal.ended
          ? app.reopenGoal({ ...about, ...(fromGoals && { fromGoals }) })
          : app.endGoal(about),
      )
    }
    case "give": {
      const short = open.filter((goal) => goal.short > 0)
      const goal = pick(short.length > 0 && one.which % 3 > 0 ? short : open, one.which)
      if (goal === undefined) return null
      const other = pick(open, one.to)
      const more = Math.floor((lists.setAside.free * one.part) / 100)
      const isShift = other !== undefined && other !== goal && one.part % 2 === 0
      const isSame = one.part === 1
      const goals = isShift
        ? [
            { id: newId(), goalId: goal.id, was: goal.holds - goal.short, now: 0 },
            {
              id: newId(),
              goalId: other.id,
              was: other.holds - other.short,
              now: other.holds + goal.holds,
            },
          ]
        : [
            {
              id: newId(),
              goalId: goal.id,
              was: goal.holds - goal.short,
              now: goal.holds + (isSame ? 0 : more),
            },
          ]
      const says = Object.fromEntries(goals.map(({ goalId, now }) => [goalId, now]))
      return { ...as(() => app.correctGoals({ goals })), says }
    }
    case "even": {
      const snapshot = await app.snapshot()
      const balance = lists.people.find(({ id }) => id === person)?.balance ?? 0
      if (balance === 0) return null
      const ends = payingBack(snapshot, { id: person, balance }).map(({ item, due }) => ({
        ...{ itemId: item.id, due, amount: item.amount },
      }))
      const categoryId = balance > 0 ? food : salary
      const input = { id: newId(), personId: person, balance, categoryId, ends }
      return as((fromGoals) => app.settlePerson({ ...input, ...(fromGoals && { fromGoals }) }))
    }
    case "plan": {
      const plan = planFor(debtOf(await app.snapshot()), one.extra * 100)
      if (plan === null) return null
      const { loan: next, was, now, payerId, from } = plan
      const input = { loanId: next.id, was, now, payerId, from }
      return as((fromGoals) => app.saveLoanPlan({ ...input, ...(fromGoals && { fromGoals }) }))
    }
    case "loan": {
      const owed = 0 - (lists.accounts.find(({ id }) => id === card)?.balance ?? 0)
      const amount = Math.floor((owed * one.part) / 100)
      if (amount <= 0) return null
      const type = typeOf("Loan")
      const fresh = {
        ...{ id: newId(), version: 0, name: `Loan ${newId().slice(0, 8)}`, typeId: type.id },
        ...{ behaviour: type.behaviour, colour: "ink" as const, opening: 0 },
        details: { rateBps: 2_400, payment: 500_00, paymentDay: 7, paidFromId: one.from },
      }
      const into =
        one.to === 0 ? { loanId: loan, newLoan: null } : { loanId: fresh.id, newLoan: fresh }
      const input = { id: newId(), cardId: card, amount, ...into }
      return as((fromGoals) => app.moveToLoan({ ...input, ...(fromGoals && { fromGoals }) }))
    }
    case "answer": {
      const card = pick(findCards(await app.home(), String), one.which)
      const choice = one.yes ? card?.yes : card?.no
      if (card === undefined || choice === undefined || !("does" in choice)) return null
      const { contract, input } = choice.does
      const send: Send = (fromGoals) => {
        // Each contract has an input of its own, and the card was made with it.
        const given = { ...(input as object), ...(fromGoals && { fromGoals }) } as never
        switch (contract) {
          case decisionContracts.putOff:
            return app.putOff(given)
          case moneyContracts.confirmStatement:
            return app.confirmStatement(given)
          case moneyContracts.endLoanPayment:
            return app.endLoanPayment(given)
          case timelineContracts.endItem:
            return app.endItem(given)
          case timelineContracts.settle:
            return app.settle(given)
          default:
            throw new Error(`no use case for ${contract.path}`)
        }
      }
      return { send, about: "answer", answered: card.key }
    }
    case "clear": {
      const snapshot = await app.snapshot()
      const [cleared] = clearedLoans(snapshot)
      if (cleared === undefined) {
        // All that is left of it is paid, so that its payment has nothing more to do.
        const owed = 0 - (lists.accounts.find(({ id }) => id === loan)?.balance ?? 0)
        if (owed <= 0) return null
        const all = { ...sides([bank, loan]), amount: owed, date: app.clock.today, note: "" }
        const input = { id: newId(), version: 0, ...all, beforeCheck: false, toBeforeCheck: false }
        const send: Send = (fromGoals) =>
          app.saveEntry({ ...input, ...(fromGoals && { fromGoals }) })
        return { send, about: "pay off" }
      }
      const next = one.moves === 0 ? null : nextToPay(debtOf(snapshot))
      const to =
        next?.state == null || next.payerId === null
          ? null
          : { loanId: next.id, was: next.state.payment, payerId: next.payerId }
      const input = { loanId: cleared.id, amount: cleared.amount, to }
      return {
        send: (fromGoals) => app.endLoanPayment({ ...input, ...(fromGoals && { fromGoals }) }),
        about: to === null ? "stop" : "move the payment",
      }
    }
    case "undo": {
      const changeId = done.at(-1 - one.which)
      if (changeId === undefined) return null
      return as((fromGoals) => app.undo({ changeId, ...(fromGoals && { fromGoals }) }))
    }
  }
}

const tables = [
  ...(["accountTypes", "accounts", "categories", "balanceChecks", "cardStatements"] as const),
  ...(["items", "transactions", "settlements", "goals", "goalCorrections", "settings"] as const),
]
/** Everything that is stored, as a start of its own. */
export async function rowsIn(app: MoneyApp): Promise<Start> {
  const all = await Promise.all(tables.map(async (table) => [table, await app.rows(table)]))
  return Object.fromEntries(all) as Start
}

export const plainOf = async (app: MoneyApp) => plainGoals(await rowsIn(app), app.clock.today)

/** The same household, with nobody who ever had a goal. */
async function withoutGoals(app: MoneyApp): Promise<MoneyApp> {
  const { transactions = [], items = [], ...rows } = await rowsIn(app)
  const plain = await openMoney({
    ...rows,
    transactions: transactions.map((one) => ({ ...one, goalId: null })),
    items: items.map((one) => ({ ...one, goalId: null })),
    ...{ goals: [], goalCorrections: [] },
  })
  plain.clock.today = app.clock.today
  plain.clock.now = app.clock.now
  return plain
}

/** Safe to spend, as it is and as it would be without goals. */
export const safeBothWays = async (app: MoneyApp) => ({
  safe: safeToSpend(await app.snapshot()),
  without: safeToSpend(await (await withoutGoals(app)).snapshot()),
})
