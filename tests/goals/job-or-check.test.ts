import * as fc from "fast-check"
import { expect, it } from "vitest"
import { addDays, type DateKey } from "../../src/shared/date"
import { runJob } from "../card-bills/play"
import {
  accountRow,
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
import { questionIn } from "./households"

/*
 * What is planned for goals and was due in the last days, and somebody who then says what of it has
 * happened. The goals hold the same whether the job ran each night, just now or not at all.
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
const drawn = fc.record({
  openings: fc.tuple(fc.integer({ min: 0, max: 40 }), fc.integer({ min: 0, max: 40 })),
  plans: fc.array(plan, { minLength: 1, maxLength: 5 }),
  deleted: fc.nat(4),
})

const nameOf = (index: number) => `Plan ${String(index)}`
const signed = ({ does, amount }: Plan) => (does === "out" ? -amount : amount)

const startOf = ({ openings, plans }: typeof drawn extends fc.Arbitrary<infer T> ? T : never) =>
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
          ? { accountId: savings }
          : does === "in"
            ? { entryKind: "in", label: "income", accountId: savings }
            : { entryKind: "move", label: "move", accountId: bank, toAccountId: savings }),
        goalId: goalIds[goal === 0 ? 0 : 1],
      }),
    ),
  }) satisfies Start

/** What a goal holds after some days, of which none leaves less than nothing in it. */
function afterDays(opening: number, plans: readonly Plan[], isOf: (one: Plan) => boolean): number {
  let holds = opening
  for (let ago = nights; ago > 0; ago--) {
    for (const one of plans) if (isOf(one) && one.ago === ago) holds += signed(one)
    holds = Math.max(0, holds)
  }
  return holds
}

const heldIn = async (app: MoneyApp) => {
  const { goals, setAside, accounts } = await app.lists()
  const holds = goalIds.map((id) => (goals.find((goal) => goal.id === id)?.holds ?? 0) / 100)
  const balances = accounts.map(({ balance }) => balance / 100)
  return { holds, balances, over: setAside.over / 100 }
}

const runs = Math.ceil(cases / 20)

it("goals hold the same, whenever the job ran", { timeout: 10_000 + runs * 100 }, async () => {
  const seen = new Set<string>()
  await fc.assert(
    fc.property(drawn, async (household) => {
      const { plans, openings } = household
      const start = startOf(household)
      const wanted = goalIds.map((_, goal) => {
        const own = plans.filter((one) => one.goal === goal)
        const settled = afterDays(
          (openings[goal] ?? 0) * 100,
          own,
          (one) => one.does !== "in" && one.happened,
        )
        // What waited for a person is put in once that person speaks of it.
        const said = own.filter(({ does, happened }) => does === "in" && happened)
        return said.reduce((sum, one) => sum + one.amount, settled)
      })
      // One that was put by and was not after all may have been spent since, and in the meantime.
      const isCertain = goalIds.map(
        (_, goal) =>
          !plans.some((one) => one.goal === goal && one.does === "move" && !one.happened),
      )

      for (const jobRan of ["each night", "just now", "never"] as const) {
        const app = await openMoney(start)
        app.clock.today = today
        const { now } = app.clock
        if (jobRan === "each night") {
          for (let ago = nights; ago > 0; ago--) {
            app.clock.today = addDays(today, -ago)
            app.clock.now = now - ago * 86_400_000
            await runJob(app)
          }
          app.clock.today = today
          app.clock.now = now
        }
        if (jobRan !== "never") await runJob(app)
        const before = await heldIn(app)

        const total = plans.reduce((sum, one) => sum + (one.happened ? signed(one) : 0), opened)
        const about = { accountId: savings, amount: total * 100 }
        const snapshot = await app.snapshot()
        const answers = Object.fromEntries(
          rowsFor(snapshot, savings, about.amount).map(({ name }) => {
            const said = plans.find((_, index) => nameOf(index) === name)
            return [name, said?.happened === true]
          }),
        )
        const input = checkFor(snapshot, about, { answers })
        const { changeId } = await app.checkBalance(input).catch((error: unknown) => {
          // The savings are always enough here, or this would be about the goals and not the job.
          throw questionIn(error) === null ? error : new Error("asked about the goals")
        })
        const after = await heldIn(app)
        expect(after.over).toBe(0)
        after.holds.forEach((holds, goal) => {
          if (isCertain[goal]) expect(holds, `${jobRan}, goal ${String(goal)}`).toBe(wanted[goal])
          else {
            seen.add("not put by")
            expect(holds, `${jobRan}, goal ${String(goal)}`).toBeLessThanOrEqual(wanted[goal] ?? 0)
          }
        })
        if (wanted.includes(0)) seen.add("emptied")
        await runJob(app)
        expect(await heldIn(app), "once the job has run again").toEqual(after)

        // Whoever deletes a payment gives the goal back what it would have had without it.
        const payments = (await app.rows("transactions")).toSorted((a, b) => (a.id < b.id ? -1 : 1))
        const gone = payments[household.deleted % (payments.length || 1)]
        const planned = plans.findIndex((_, index) => idOf(nameOf(index)) === gone?.itemId)
        const one = plans[planned]
        if (gone !== undefined && one?.does === "out" && isCertain[one.goal]) {
          app.clock.now += 60_000
          const about = { id: gone.id, version: gone.version, bill: "skipped" as const }
          const removed = await app.removeEntry(about)
          const without = plans.filter((other) => other !== one && other.goal === one.goal)
          const rest = afterDays(
            (openings[one.goal] ?? 0) * 100,
            without,
            ({ does, happened }) => does !== "in" && happened,
          )
          const said = without.filter(({ does, happened }) => does === "in" && happened)
          expect((await heldIn(app)).holds[one.goal], "once a payment is deleted").toBe(
            said.reduce((sum, { amount }) => sum + amount, rest),
          )
          app.clock.now += 1_000
          await app.undo({ changeId: removed.changeId ?? "" })
          expect(await heldIn(app), "and once that is taken back").toEqual(after)
          seen.add("deleted")
          // The check wrote that payment too, and is not the last to have changed it any more.
          continue
        }
        if (changeId === null) throw new Error("nothing was stored")
        app.clock.now += 1_000
        await app.undo({ changeId })
        if (jobRan !== "never") {
          expect(await heldIn(app), "once the check is taken back").toEqual(before)
          seen.add("undone")
        }
      }
    }),
    { numRuns: runs },
  )
  expect([...seen].toSorted()).toEqual(["deleted", "emptied", "not put by", "undone"])
})
