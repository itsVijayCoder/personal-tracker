import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { type MoneySnapshot, project, safeToSpend } from "../../src/modules/timeline/domain"
import { addDays, daysBetween } from "../../src/shared/date"
import { runJob } from "../card-bills/play"
import { billRow, idOf } from "../fixtures/lists"
import { openMoney } from "../memory/money-app"
import type { Start } from "../memory/world"
import { cases, time } from "../properties/check-rows"
import { billsOut, type PlainWorld } from "./plain-check"
import { anyWorld, momentOf, names, startOfWorld, today } from "./random-world"

const counted = [idOf(names.bank), idOf(names.cash)]
const counts = (id: string | null) => id !== null && counted.includes(id)

/** A household whose last bill can have another payer than the card has since. */
function startWith(world: PlainWorld, [older, since]: readonly [string, string]): Start {
  const start = startOfWorld(world)
  const rows = start.cardStatements ?? []
  const last = billsOut(world)
    .slice(0, 1)
    .map(({ day, due, end }) =>
      billRow(names.card, {
        ...{ statementDate: day, dueDate: due, endsOn: end, amount: 0, confirmed: false },
      }),
    )
  const isKnown = rows.some(({ statementDate }) => statementDate === last[0]?.statementDate)
  return {
    ...start,
    accounts: (start.accounts ?? []).map((one) =>
      one.id === idOf(names.card) ? { ...one, paidFromId: since } : one,
    ),
    cardStatements: [...rows, ...(isKnown ? [] : last)].map((one) => ({
      ...one,
      paidFromId: older,
    })),
  }
}

/** Which money pays the cards, and the next payday if there is one. */
const settingsOfHome = fc.record({
  cardsPaidFrom: fc.constantFrom("now", "next"),
  payday: fc.option(fc.integer({ min: 7, max: 40 }).map((days) => addDays(today, days))),
})
type HomeSettings = typeof settingsOfHome extends fc.Arbitrary<infer T> ? T : never

const safeOf = (snapshot: MoneySnapshot, { cardsPaidFrom, payday }: HomeSettings) =>
  safeToSpend({
    ...snapshot,
    settings: { ...snapshot.settings, cushion: 0, cardsPaidFrom },
    mainIncome: { payday, late: null },
  }).raw

/** What the horizon says of one day by which all is paid, whichever day it is looked at. */
const horizonOf = (snapshot: MoneySnapshot) =>
  project(snapshot, daysBetween(snapshot.today, addDays(today, 70))).at(-1)?.balance

describe("safe to spend and the horizon, overnight", () => {
  it("are the same in the morning when nobody did anything", time, async () => {
    const payer = fc.constantFrom(idOf(names.bank), idOf(names.savings))
    await fc.assert(
      fc.property(anyWorld, fc.tuple(payer, payer), settingsOfHome, async (world, payers, home) => {
        const [out] = billsOut(world)
        const plans = world.plans.filter(({ from, to, is, due }) => {
          // A payment planned after the due day may be the late one of that bill. Only a person can
          // say so, and until then it counts for what is owed.
          const isLate = out !== undefined && out.due >= today && due > out.due
          if (to === names.card && isLate && counts(payers[0])) return false
          // One that has not gone out moves on by a day each night.
          if (is === "waits") return false
          const [one, other] = [from && idOf(from), to && idOf(to)]
          // Money that comes in is counted once it is there, and a loan is another matter.
          return from !== null && to !== names.loan && !(counts(other) && !counts(one))
        })
        const app = await openMoney(startWith({ ...world, plans }, payers))
        app.clock.now = momentOf(world)
        await runJob(app)
        const first = await app.snapshot()
        const [figures, horizon] = [[safeOf(first, home)], [horizonOf(first)]]
        const ends = first.cards[0]?.bills.at(-1)?.endsOn ?? today
        for (let day = 1; day <= 6; day++) {
          // What is not paid by then goes on the next bill, and so to its payer and its due day.
          const isMoved = home.cardsPaidFrom === "next" || payers[0] !== payers[1]
          if (isMoved && addDays(today, day) > ends) break
          // Without a payday the days go on, and a later bill comes into them.
          if (home.cardsPaidFrom === "next" && home.payday === null) break
          app.clock.today = addDays(today, day)
          app.clock.now += 86_400_000
          await runJob(app)
          const snapshot = await app.snapshot()
          // The app asks which bill a transfer pays that can be for the one before, and until then
          // it waits.
          const isAsked = ({ settlements }: MoneySnapshot["items"][number]) =>
            settlements.some(({ result }) => result === "reopened")
          if (snapshot.items.some(isAsked)) break
          figures.push(safeOf(snapshot, home))
          horizon.push(horizonOf(snapshot))
        }
        // What somebody else is planned to pay changes nothing until it is there. It can only help.
        const isHelped = plans.some(
          ({ from, to }) => to === names.card && !counts(idOf(from ?? "")),
        )
        const wanted = isHelped ? figures.toSorted((a, b) => a - b) : figures.map(() => figures[0])
        expect(figures).toEqual(wanted)
        expect(new Set(horizon).size, String(horizon)).toBe(1)
      }),
      { numRuns: Math.ceil(cases / 10) },
    )
  })
})
