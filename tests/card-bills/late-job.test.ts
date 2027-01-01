import * as fc from "fast-check"
import { expect, it } from "vitest"
import { addDays, type DateKey } from "../../src/shared/date"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  idOf,
  itemRow,
  startCategories,
  startTypes,
} from "../fixtures/lists"
import { checkFor, expectedOn } from "../helpers/check-balance"
import { type MoneyApp, openMoney } from "../memory/money-app"
import { cases, time } from "../properties/check-rows"
import { runJob } from "./play"

/*
 * A card that is used for months, with transfers to it that were planned. The job runs every morning
 * in one household and misses some days in the other. What it stores is the same once it has run
 * again: a transfer of which only a person can say what it paid waits in both.
 */

const first: DateKey = "2026-11-02"
const card = idOf("Everyday card")
const day = fc.nat(110).map((after) => addDays(first, after))
const amount = fc.constantFrom(500_00, 1_200_00, 3_000_00)
const drawn = fc.record({
  statementDay: fc.constantFrom(5, 12, 20, 28),
  dueDay: fc.constantFrom(1, 8, 17),
  charges: fc.array(fc.record({ day, amount }), { minLength: 3, maxLength: 9 }),
  planned: fc.array(fc.record({ day, amount, isMonthly: fc.boolean() }), {
    minLength: 1,
    maxLength: 3,
  }),
  /** When somebody looks at the card, and it owes what the app says. */
  looks: fc.array(day, { maxLength: 3 }),
  /** Mostly the days after one of them. */
  gaps: fc.array(
    fc.record({
      of: fc.nat(2),
      after: fc.constantFrom(0, 1, 1, 1, 2, 14, 31),
      days: fc.integer({ min: 1, max: 12 }),
    }),
    { minLength: 1, maxLength: 3 },
  ),
})
type Drawn = typeof drawn extends fc.Arbitrary<infer T> ? T : never

const open = ({ statementDay, dueDay, planned }: Drawn) =>
  openMoney({
    accountTypes: startTypes,
    categories: startCategories,
    accounts: [
      accountRow("Main bank"),
      cardRow("Everyday card", { position: 1, statementDay, dueDay }),
    ],
    balanceChecks: [
      checkRow("Main bank", 500_000_00, { date: first, checkedAt: 1 }),
      checkRow("Everyday card", 0, { date: first, checkedAt: 1 }),
    ],
    items: planned.map(({ isMonthly, ...one }, index) =>
      itemRow(`Transfer ${String(index)}`, {
        ...({ entryKind: "move", label: "move", categoryId: null, toAccountId: card } as const),
        ...{ amount: one.amount, startsOn: one.day },
        rule: isMonthly
          ? { repeats: "month", every: 1, day: Number(one.day.slice(8)) }
          : { repeats: "once" },
      }),
    ),
  })
const on = (app: MoneyApp, today: DateKey) => {
  app.clock.today = today
  app.clock.now = Date.parse(`${today}T01:00:00Z`)
}
const stored = async (app: MoneyApp) => ({
  days: (await app.rows("settlements"))
    .map(({ itemId, date, result }) => [date, result, itemId].join(" "))
    .sort(),
  entries: (await app.rows("transactions"))
    .map(({ date, amount: paid, itemId, kind }) => [date, kind, paid, itemId].join(" "))
    .sort(),
})

it("the job stores the same when it missed some days", time, async () => {
  let waits = 0
  await fc.assert(
    fc.property(drawn, async (draw) => {
      const [daily, late] = [await open(draw), await open(draw)]
      const isMissed = (today: DateKey) =>
        draw.gaps.some(({ of, after, days }) => {
          const from = addDays(draw.planned[of % draw.planned.length]?.day ?? first, after)
          return today >= from && today < addDays(from, days)
        })
      for (let today = first; today < addDays(first, 130); today = addDays(today, 1)) {
        for (const app of [daily, late]) on(app, today)
        await runJob(daily)
        if (isMissed(today)) continue
        await runJob(late)
        expect(await stored(late), `on ${today}`).toEqual(await stored(daily))
        if (draw.looks.includes(today))
          for (const app of [daily, late]) {
            const snapshot = await app.snapshot()
            const amount = expectedOn(snapshot, card)
            const about = { ...checkFor(snapshot, { accountId: card, amount }), id: idOf(today) }
            await app.checkBalance(about)
          }
        // Somebody uses the card only on days on which the job has run.
        for (const [index, { day: when, amount: spent }] of draw.charges.entries()) {
          if (when !== today) continue
          for (const app of [daily, late])
            await app.saveEntry({
              ...{ id: idOf(`Charge ${String(index)}`), version: 0, kind: "out", accountId: card },
              ...{ toAccountId: null, amount: spent, date: today, note: "" },
              ...{ categoryId: categoryOf("Food").id, beforeCheck: false, toBeforeCheck: false },
            })
        }
      }
      waits += (await stored(daily)).days.filter((one) => one.includes("reopened")).length
    }),
    { numRuns: Math.ceil(cases / 40) },
  )
  if (cases >= 2_000) expect(waits).toBeGreaterThan(10)
})
