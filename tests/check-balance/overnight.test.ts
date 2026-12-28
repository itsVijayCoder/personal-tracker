import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { nextOn } from "../../src/modules/money/domain/month-day"
import {
  type MoneySnapshot,
  project,
  safeToSpend,
  windowOf,
} from "../../src/modules/timeline/domain"
import { cardsIn } from "../../src/modules/timeline/domain/movements"
import { addDays, addMonths, type DateKey, daysBetween } from "../../src/shared/date"
import { runJob } from "../card-bills/play"
import { billRow, idOf, itemRow } from "../fixtures/lists"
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

const out = ({ cards }: MoneySnapshot) => cards[0]?.bills.at(-1)?.dueDate
/** The days on which the bills after the one that is out are due. */
const laterDueDays = ({ cards, accounts }: MoneySnapshot): DateKey[] => {
  const card = cardsIn({ accounts })[0]?.account.card
  const ends = cards[0]?.bills.at(-1)?.endsOn
  if (card === undefined || ends === undefined) return []
  return [0, 1, 2].map((months) => nextOn(card.dueDay, addMonths(ends, months)))
}

/** Which money pays the cards, and the next payday if there is one. */
const settingsOfHome = fc.record({
  cardsPaidFrom: fc.constantFrom("now", "next"),
  payday: fc.option(fc.integer({ min: 7, max: 60 }).map((days) => addDays(today, days))),
})
type HomeSettings = typeof settingsOfHome extends fc.Arbitrary<infer T> ? T : never

/** The last day that safe to spend looks at when there is no payday. */
const lastDayOf = ({ today }: MoneySnapshot) => windowOf({ today, mainIncome: null }).to

const safeOf = (snapshot: MoneySnapshot, { cardsPaidFrom, payday }: HomeSettings) =>
  safeToSpend({
    ...snapshot,
    settings: { ...snapshot.settings, cushion: 0, cardsPaidFrom },
    mainIncome: { payday, late: null },
  }).raw

/** What the horizon says of each day up to one by which all is paid. */
const horizonOf = (snapshot: MoneySnapshot) =>
  project(snapshot, daysBetween(snapshot.today, addDays(today, 130))).map(({ balance }) => balance)

/** Two payments a week at most, so that some are on both sides of a statement and of a due day. */
const spread = fc.integer({ min: 1, max: 5 })
/** So many nights, one of which is looked at now and then. */
const nights = fc.uniqueArray(fc.integer({ min: 1, max: 45 }), { minLength: 1, maxLength: 5 })

/** Payments to the card that fall before a statement, after a due day and across two bills. */
const cardPayments = fc.oneof(
  fc.constant([]),
  fc.array(
    fc.record({
      from: fc.constantFrom(names.bank, names.savings),
      to: fc.constant(names.card),
      amount: fc.integer({ min: 1, max: 30 }).map((some) => some * 100),
      due: fc.integer({ min: 1, max: 45 }).map((days) => addDays(today, days)),
      is: fc.constant("open" as const),
    }),
    { minLength: 1, maxLength: 3 },
  ),
)

/** One transfer to the card that comes again and again, as many people pay theirs. */
const standing = fc.option(
  fc.record({
    from: fc.constantFrom(names.bank, names.savings),
    amount: fc.integer({ min: 1, max: 30 }).map((some) => some * 100_00),
    startsOn: fc.integer({ min: 1, max: 25 }).map((days) => addDays(today, days)),
    weeks: fc.option(fc.integer({ min: 1, max: 3 })),
  }),
  { freq: 2 },
)
type Standing = typeof standing extends fc.Arbitrary<infer T> ? T : never

function withStanding(start: Start, transfer: Standing): Start {
  if (transfer === null) return start
  const { from, amount, startsOn, weeks } = transfer
  const day = Number(startsOn.slice(-2))
  const item = itemRow("Standing", {
    ...{ entryKind: "move", label: "move", accountId: idOf(from), toAccountId: idOf(names.card) },
    ...{ amount, startsOn },
    rule: weeks === null ? { repeats: "month", every: 1, day } : { repeats: "week", every: weeks },
  })
  return { ...start, items: [...(start.items ?? []), item] }
}

describe("safe to spend and the horizon, overnight", () => {
  it("are the same in the morning when nobody did anything", time, async ({ annotate }) => {
    const payer = fc.constantFrom(idOf(names.bank), idOf(names.savings))
    const seen = { figures: 0, horizons: 0, "after a statement": 0, "with a card payment": 0 }
    await fc.assert(
      fc.property(
        anyWorld,
        fc.tuple(payer, payer),
        settingsOfHome,
        spread,
        nights,
        cardPayments,
        standing,
        async (world, payers, home, step, days, payments, transfer) => {
          const plans = world.plans
            .filter(({ from, to, is }) => {
              // One that has not gone out moves on by a day each night.
              if (is === "waits") return false
              const [one, other] = [from && idOf(from), to && idOf(to)]
              // Money that comes in is counted once it is there, and a loan is another matter.
              return from !== null && to !== names.loan && !(counts(other) && !counts(one))
            })
            .map((plan) => {
              const ahead = daysBetween(today, plan.due)
              return ahead > 0 ? { ...plan, due: addDays(today, ahead * step) } : plan
            })
            .concat(payments.map((one, index) => ({ name: `Payment ${String(index)}`, ...one })))
          const app = await openMoney(
            withStanding(startWith({ ...world, plans }, payers), transfer),
          )
          app.clock.now = momentOf(world)
          await runJob(app)
          const first = await app.snapshot()
          const [figures, horizon] = [[safeOf(first, home)], horizonOf(first)]

          const dueDays = [out(first), ...laterDueDays(first)]
          // A payment planned after a due day may be the late one of that bill. Only a person can say
          // so, and until then safe to spend counts it for what is owed.
          const isLate = plans.some(
            ({ from, to, due }) =>
              to === names.card &&
              counts(idOf(from ?? "")) &&
              dueDays.some((day) => day !== undefined && day >= today && due > day),
          )
          const ends = first.cards[0]?.bills.at(-1)?.endsOn ?? today
          for (const day of days.toSorted((a, b) => a - b)) {
            const date = addDays(today, day)
            // What is not paid by the next statement goes on that bill, and so to its payer.
            const isMoved = payers[0] !== payers[1] && date > ends
            if (isMoved) break
            app.clock.now += daysBetween(app.clock.today, date) * 86_400_000
            app.clock.today = date
            await runJob(app)
            const snapshot = await app.snapshot()
            // The app asks which bill a transfer pays that can be for the one before, and until then
            // it waits.
            const isAsked = ({ settlements }: MoneySnapshot["items"][number]) =>
              settlements.some(({ result }) => result === "reopened")
            if (snapshot.items.some(isAsked)) break
            const inTheMorning = horizonOf(snapshot)
            const said = horizon.slice(-inTheMorning.length)
            // A bill that waits leaves today, or is on the next one once that is made. Its day can move
            // on then, so no day has less than was said, and in the end it is the same.
            const isCarried = date > ends
            expect(
              inTheMorning.map((balance, index) =>
                isCarried ? Math.min(balance, said[index] ?? 0) : balance,
              ),
              date,
            ).toEqual(said)
            expect(inTheMorning.at(-1), date).toBe(said.at(-1))
            seen.horizons++
            if (date > ends) seen["after a statement"]++
            if (plans.some(({ to }) => to === names.card)) seen["with a card payment"]++

            // With a payday the days end on it, and a bill that moves on can be due after it. Without
            // one they go on, and a later bill comes into them.
            const isNext = home.cardsPaidFrom === "next"
            // One that comes again is after some due day, and more of it comes into the days.
            if (transfer !== null) continue
            if (isLate || (isNext && (home.payday === null || date > ends))) continue
            if (home.payday !== null && date >= home.payday) continue
            const isNewInDays = ({ due }: { due: DateKey }) =>
              due > lastDayOf(first) && due <= lastDayOf(snapshot)
            // Without a payday the days move on, and a plan comes into them.
            if (home.payday === null && plans.some(isNewInDays)) continue
            figures.push(safeOf(snapshot, home))
            seen.figures++
          }
          // What somebody else is planned to pay changes nothing until it is there. It can only help.
          const isHelped = plans.some(
            ({ from, to }) => to === names.card && !counts(idOf(from ?? "")),
          )
          const wanted = isHelped
            ? figures.toSorted((a, b) => a - b)
            : figures.map(() => figures[0])
          expect(figures).toEqual(wanted)
        },
      ),
      { numRuns: Math.ceil(cases / 10) },
    )
    await annotate(JSON.stringify(seen))
  })
})
