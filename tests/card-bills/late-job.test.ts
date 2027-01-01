import * as fc from "fast-check"
import { expect, it } from "vitest"
import { addDays, addMonths, type DateKey } from "../../src/shared/date"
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
 * in one household and misses some days in the other, and the card gets other days. What it stores is
 * the same once it has run again, until it has missed the morning after a transfer: what was there on
 * it nobody knows any more, so that transfer waits for a person. And where two statements were missed
 * a bill is not known any more: what it asked for is in the next one, and is paid once.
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
  /** When the card gets other days. */
  terms: fc.array(
    fc.record({ day, statementDay: fc.constantFrom(5, 12, 28), dueDay: fc.constantFrom(1, 11) }),
    { minLength: 1, maxLength: 3 },
  ),
  /** When somebody looks at the card, and it owes what the app says. */
  looks: fc.array(day, { maxLength: 3 }),
  /** Mostly the days after one of them. */
  gaps: fc.array(
    fc.record({
      of: fc.nat(2),
      after: fc.constantFrom(0, 1, 1, 1, 2, 14, 31),
      days: fc.oneof(
        { arbitrary: fc.integer({ min: 1, max: 12 }), weight: 5 },
        { arbitrary: fc.integer({ min: 28, max: 65 }), weight: 1 },
      ),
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

const toCard = async (app: MoneyApp) =>
  (await app.rows("transactions")).filter(({ toAccountId }) => toAccountId === card)
const sentTo = async (app: MoneyApp) =>
  (await toCard(app)).reduce((sum, { amount: sent }) => sum + sent, 0)
/** The days on which a bill was taken as paid. */
const dueIn = async (app: MoneyApp) =>
  (await toCard(app)).flatMap(({ itemId, date }) => (itemId === null ? [date] : []))

const giveDays = async (app: MoneyApp, days: { statementDay: number; dueDay: number }) => {
  const {
    id,
    version,
    name,
    typeId,
    behaviour,
    colour,
    counts,
    limit,
    card: known,
  } = await app.account("Everyday card")
  if (known === null) throw new Error("no card")
  const details = { counts, limit, ...known, ...days }
  await app.saveAccount({
    ...{ id, version, name, typeId, behaviour, colour, opening: null, details },
  })
}

it("the job stores the same when it missed some days, or asks", time, async () => {
  const seen = { waits: 0, missed: 0, older: 0, compared: 0, terms: 0 }
  await fc.assert(
    fc.property(drawn, async (draw) => {
      const [daily, late] = [await open(draw), await open(draw)]
      const waiting = async () =>
        (await stored(daily)).days.filter((one) => one.includes("reopened")).length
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
        const passed = (await late.rows("settlements")).filter(({ date }) =>
          isMissed(addDays(date, 1)),
        )
        expect(passed.filter(({ result }) => result !== "reopened")).toEqual([])
        if (passed.length > 0) {
          seen.missed++
          seen.waits += await waiting()
          return
        }
        if ((await dueIn(daily)).some((due) => isMissed(due) && addMonths(due, 1) < today)) {
          const [one, other] = [await stored(late), await stored(daily)]
          const isPaid = (said: string) => said.includes(" paid ")
          expect(other.days).toEqual(expect.arrayContaining(one.days.filter(isPaid)))
          expect(await sentTo(late)).toBeLessThanOrEqual(await sentTo(daily))
          seen.older++
          return
        }
        expect(await stored(late), `on ${today}`).toEqual(await stored(daily))
        seen.compared++
        for (const { day: when, ...days } of draw.terms) {
          if (when !== today) continue
          for (const app of [daily, late]) await giveDays(app, days)
          seen.terms++
        }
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
      seen.waits += await waiting()
    }),
    { numRuns: Math.ceil(cases / 20) },
  )
  if (cases < 2_000) return
  const { older, ...often } = seen
  for (const [what, times] of Object.entries(often)) expect(times, what).toBeGreaterThan(10)
  if (cases >= 60_000) expect(older).toBeGreaterThan(10)
})
