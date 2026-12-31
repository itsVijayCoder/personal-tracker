import * as fc from "fast-check"
import { expect, it } from "vitest"
import type { StoredEntry } from "../../src/modules/money/domain"
import { addDays, type DateKey } from "../../src/shared/date"
import { newId } from "../../src/shared/id"
import { runJob } from "../card-bills/play"
import {
  accountRow,
  categoryOf,
  checkRow,
  goalRow,
  idOf,
  itemRow,
  startCategories,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { checkFor, rowsFor } from "../helpers/check-balance"
import { type MoneyApp, openMoney } from "../memory/money-app"
import type { Start } from "../memory/world"
import { cases } from "../properties/check-rows"

/*
 * What is planned for goals and was due in the last days, and somebody who then says what of it has
 * happened, and later that it was something else. The goals hold the same to the rupee, whether the
 * job ran each night, just now or not at all, and each Undo gives back what they held before.
 */

const today: DateKey = "2026-12-25"
const nights = 6
const [bank, savings] = [idOf("Main bank"), idOf("Savings")]
const goalIds = [idOf("Bike"), idOf("Trip")] as const
const opened = 60_000

/** `out` leaves the savings, `move` is put by, and `in` waits for a person. In rupees. */
const plan = fc.record({
  does: fc.constantFrom("out", "out", "move", "in"),
  amount: fc.integer({ min: 1, max: 50 }).map((some) => some * 100),
  ago: fc.integer({ min: 1, max: nights - 1 }),
  goal: fc.nat(1),
  /** What somebody says of it. */
  happened: fc.boolean(),
})
type Plan = typeof plan extends fc.Arbitrary<infer T> ? T : never
/** Often nothing, so that what leaves the savings is often more than there is. */
const opening = fc.oneof({ weight: 2, arbitrary: fc.constant(0) }, fc.integer({ min: 0, max: 40 }))
const drawn = fc.record({
  openings: fc.tuple(opening, opening),
  plans: fc.array(plan, { minLength: 1, maxLength: 5 }),
  /** What somebody says later, of one of the payments or of a goal. */
  later: fc.array(
    fc.record({
      says: fc.constantFrom("not made", "not made", "another amount", "another amount", "holds"),
      which: fc.nat(9),
      amount: fc.oneof(fc.constant(0), { weight: 2, arbitrary: fc.integer({ min: 1, max: 50 }) }),
    }),
    { minLength: 2, maxLength: 5 },
  ),
})
type Drawn = typeof drawn extends fc.Arbitrary<infer T> ? T : never

const nameOf = (index: number) => `Plan ${String(index)}`
const signed = ({ does, amount }: Plan) => (does === "out" ? -amount : amount)

const startOf = ({ openings, plans }: Drawn) =>
  ({
    accountTypes: startTypes,
    categories: startCategories,
    accounts: [
      accountRow("Main bank"),
      accountRow("Savings", { position: 1, typeId: typeOf("Savings").id }),
    ],
    balanceChecks: ["Main bank", "Savings"].map((name) =>
      checkRow(name, opened * 100, { date: addDays(today, -nights - 1) }),
    ),
    goals: ["Bike", "Trip"].map((name, position) =>
      goalRow(name, { position, opening: (openings[position] ?? 0) * 10_000 }),
    ),
    items: plans.map(({ does, amount, ago, goal }, index) =>
      itemRow(nameOf(index), {
        ...{ rule: { repeats: "once" }, startsOn: addDays(today, -ago), amount: amount * 100 },
        ...(does === "out"
          ? { accountId: savings, categoryId: categoryOf("Food").id }
          : does === "in"
            ? {
                ...{ entryKind: "in", label: "income", accountId: savings },
                categoryId: categoryOf("Salary").id,
              }
            : { entryKind: "move", label: "move", accountId: bank, toAccountId: savings }),
        goalId: goalIds[goal === 0 ? 0 : 1],
      }),
    ),
  }) satisfies Start

/** What the goals hold and are short of, what the accounts hold, and what is missing. In rupees. */
async function heldIn(app: MoneyApp) {
  const { goals, setAside, accounts } = await app.lists()
  return {
    goals: goalIds.map((id) => {
      const { holds = 0, short = 0 } = goals.find((goal) => goal.id === id) ?? {}
      return { holds: holds / 100, short: short / 100 }
    }),
    balances: accounts.map(({ balance }) => balance / 100),
    over: setAside.over / 100,
  }
}

const ways = ["each night", "just now", "never"] as const
/** Opens the household once some nights are over. */
async function openAfter(start: Start, jobRan: (typeof ways)[number]): Promise<MoneyApp> {
  const app = await openMoney(start)
  const { now } = app.clock
  for (let ago = jobRan === "each night" ? nights : 0; ago > 0; ago--) {
    app.clock.today = addDays(today, -ago)
    app.clock.now = now - ago * 86_400_000
    await runJob(app)
  }
  app.clock.today = today
  app.clock.now = now
  if (jobRan !== "never") await runJob(app)
  return app
}

/** Somebody reads what is in the savings, and says of everything whether it has happened. */
async function checkSavings(app: MoneyApp, plans: readonly Plan[]) {
  const total = plans.reduce((sum, one) => sum + (one.happened ? signed(one) : 0), opened)
  const about = { accountId: savings, amount: total * 100 }
  const snapshot = await app.snapshot()
  const answers = Object.fromEntries(
    rowsFor(snapshot, savings, about.amount).map(({ name }) => {
      const said = plans.find((_, index) => nameOf(index) === name)
      return [name, said?.happened === true]
    }),
  )
  return app.checkBalance(checkFor(snapshot, about, { answers }))
}

/** Says of one payment that it was not made or was another one. The real one replaces a guess. */
async function sayOf(app: MoneyApp, row: StoredEntry, amount: number | null) {
  const { id, version, kind, accountId, toAccountId, categoryId, goalId, date, itemId } = row
  if (amount === null) return app.removeEntry({ id, version, bill: "skipped" })
  const same = { kind, accountId, toAccountId, categoryId, goalId, date, note: "" }
  const entry = { ...same, amount: amount * 100, beforeCheck: true, toBeforeCheck: true }
  return row.assumed && itemId !== null
    ? app.settle({ itemId, date, result: "paid", entry: { ...entry, id: newId(), version: 0 } })
    : app.saveEntry({ ...entry, id, version, bill: "skipped" })
}

const runs = Math.ceil(cases / 20)

it("goals hold the same, whenever the job ran", { timeout: 10_000 + runs * 100 }, async () => {
  const seen = new Set<string>()
  await fc.assert(
    fc.property(drawn, fc.constantFrom(...ways), async (household, jobRan) => {
      const { plans, openings, later } = household
      const app = await openAfter(startOf(household), jobRan)
      /** What each payment did in the end, and what was said of each goal beside them. */
      const paid = plans.map((one) => (one.happened ? signed(one) : 0))
      const said = openings.map((opening) => opening * 100)
      const sumOf = (goal: number) =>
        plans.reduce(
          (sum, one, index) => (one.goal === goal ? sum + (paid[index] ?? 0) : sum),
          said[goal] ?? 0,
        )
      const isRight = async (about: string) => {
        const held = await heldIn(app)
        const sums = goalIds.map((_, goal) => sumOf(goal))
        expect(held.goals, `${jobRan}, ${about}`).toEqual(
          sums.map((sum) => ({ holds: Math.max(0, sum), short: Math.max(0, 0 - sum) })),
        )
        expect(held.over, about).toBe(0)
        return held
      }
      /** Does it, takes it back, and does it again, as somebody who is not sure. */
      const twice = async (does: () => Promise<{ changeId: string | null }>, about: string) => {
        const before = await heldIn(app)
        app.clock.now += 60_000
        const { changeId } = await does()
        const after = await isRight(about)
        if (changeId === null) return
        app.clock.now += 1_000
        await app.undo({ changeId })
        // Before the job has run the figures know nothing of the nights, and Undo runs it no more.
        if (jobRan !== "never") expect(await heldIn(app), `${about}, undone`).toEqual(before)
        app.clock.now += 1_000
        await does()
        expect(await heldIn(app), `${about}, done again`).toEqual(after)
      }

      await twice(() => checkSavings(app, plans), "the check")
      const checked = await isRight("the check")
      if (checked.goals.some(({ short }) => short > 0)) seen.add("short")
      await runJob(app)
      expect(await heldIn(app), "once the job has run again").toEqual(checked)

      for (const { says, which, amount } of later) {
        const { goals } = await heldIn(app)
        const isShort = (goal: number) => (goals[goal]?.short ?? 0) > 0
        const count = (what: string, goal: number) => isShort(goal) && seen.add(`${what} of short`)
        if (says === "holds") {
          const goal = which % goalIds.length
          const goalId = goalIds[goal] ?? ""
          count(amount === 0 ? "nothing" : "some", goal)
          said[goal] = (said[goal] ?? 0) + amount * 100 - sumOf(goal)
          const { holds = 0, short = 0 } = goals[goal] ?? {}
          const was = (holds - short) * 100
          const change = { id: newId(), goalId, was, now: amount * 10_000 }
          await twice(() => app.correctGoals({ goals: [change] }), says)
          continue
        }
        const index = which % plans.length
        const one = plans[index]
        const find = async () => {
          const rows = await app.rows("transactions")
          return rows.find(({ itemId }) => itemId === idOf(nameOf(index)))
        }
        const row = await find()
        if (one === undefined || row === undefined) continue
        const really = says === "not made" ? null : (amount + 1) * 100
        count(row.assumed ? `${says}, assumed,` : says, one.goal)
        paid[index] = really === null ? 0 : signed({ ...one, amount: really })
        await twice(async () => sayOf(app, (await find()) ?? row, really), says)
      }
    }),
    { numRuns: runs * ways.length },
  )
  expect([...seen].toSorted()).toEqual([
    ...["another amount of short", "another amount, assumed, of short", "not made of short"],
    ...["not made, assumed, of short", "nothing of short", "short", "some of short"],
  ])
})
