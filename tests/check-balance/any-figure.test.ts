import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { isGuess } from "../../src/modules/money/domain/card-facts"
import { cardBills, type CheckInput, type Entry, openBill } from "../../src/modules/money/domain"
import { afterCheck, type MoneySnapshot, withTimePassed } from "../../src/modules/timeline/domain"
import { newId } from "../../src/shared/id"
import { idOf } from "../fixtures/lists"
import { expectedOn, rowsFor } from "../helpers/check-balance"
import { type MoneyApp, openMoney } from "../memory/money-app"
import { runJob } from "../card-bills/play"
import { cases, time } from "../properties/check-rows"
import {
  billsTaken,
  holds,
  leftOnBill,
  nameOf,
  plainCheck,
  type PlainAnswers,
  type PlainWorld,
  rowsToAnswer,
  timePassed,
} from "./plain-check"
import { anyWorld, type Holder, momentOf, names, startOfWorld, today } from "./random-world"

/*
 * Any household, and somebody who types any figure and says anything about what is planned. What
 * comes out has to be what the plain version makes of it, and what the page promises.
 */

const all = Object.values(names)

/** Everything that a check could change, in rupees. */
interface Shown {
  holds: Record<string, number>
  plans: Record<string, string>
  taken: string[]
  left: number
}

const plainShown = (world: PlainWorld): Shown => ({
  holds: Object.fromEntries(all.map((name) => [name, holds(world, name)])),
  plans: Object.fromEntries(
    world.plans.map(({ name, is }) => [
      name,
      is === "assumed" || is === "done" ? `${is} ${String(world.paid[name]?.amount)}` : is,
    ]),
  ),
  taken: billsTaken(world).map(({ day, amount }) => `${day} ${String(amount)}`),
  left: leftOnBill(world),
})

/** The same of the app. `paid` finds a payment by its id, which the snapshot need not have. */
function appShown(snapshot: MoneySnapshot, paid: (id: string | null) => number | undefined): Shown {
  const { accounts, items, assumed, cards } = snapshot
  const [facts] = cards
  if (facts === undefined) throw new Error("no card")
  const stateOf = ({ settlements }: MoneySnapshot["items"][number]) => {
    const [settlement] = settlements
    if (settlement === undefined) return "open"
    if (settlement.result === "reopened") return "waits"
    if (settlement.result === "skipped") return "skipped"
    const { transactionId } = settlement
    const isAssumed = assumed.some(({ id }) => id === transactionId)
    return `${isAssumed ? "assumed" : "done"} ${String((paid(transactionId) ?? Number.NaN) / 100)}`
  }
  return {
    holds: Object.fromEntries(
      all.map((name) => [
        name,
        (accounts.find(({ account }) => account.name === name)?.balance ?? Number.NaN) / 100,
      ]),
    ),
    plans: Object.fromEntries(
      items
        .filter(({ item }) => item.label !== "loan")
        .map((state) => [state.item.name, stateOf(state)]),
    ),
    taken: assumed
      .filter((entry) => isGuess(entry, facts))
      .toSorted((a, b) => (a.date < b.date ? -1 : 1))
      .map(({ date, amount }) => `${date} ${String(amount / 100)}`),
    left: (openBill(cardBills(facts, today))?.left ?? 0) / 100,
  }
}

/** What time has settled, all of it or no more than so many dates. */
function settledIn(snapshot: MoneySnapshot, now: number, most?: number): Shown {
  // Each is planned once, so this many runs are enough, and one with nothing left changes nothing.
  const facts = snapshot.items.reduce((some) => withTimePassed(some, now, most), snapshot)
  return appShown(facts, (id) => facts.assumed.find((entry) => entry.id === id)?.amount)
}

const stored = async (app: MoneyApp): Promise<Shown> => {
  const entries = await app.rows("transactions")
  return appShown(await app.snapshot(), (id) => entries.find((one) => one.id === id)?.amount)
}

/** Every table that a check writes to, but for what only counts the changes. */
async function tablesOf(app: MoneyApp) {
  const plain = <T extends { id: string; version: number; updatedAt: number }>(
    rows: readonly T[],
  ) =>
    rows
      .map((row) => ({ ...row, version: 0, updatedAt: 0 }))
      .toSorted((a, b) => (a.id < b.id ? -1 : 1))
  return {
    checks: plain(await app.rows("balanceChecks")),
    entries: plain(await app.rows("transactions")),
    settlements: plain(await app.rows("settlements")),
    statements: plain(await app.rows("cardStatements")),
  }
}

/** Each is several checks of a whole household, each of them twice. */
const runs = Math.ceil(cases / 20)
/** What has to come up, or the comparison says little. The second ones are rarer. */
const often = ["untouched", "a bill", "a date", "a date opened again", "two or more", "undone"]
const rarely = [
  ...["withdrawal", "asks for the other account", "a bill opened again", "unanswered"],
  ...["a bill that nobody spoke of stays open", "a payment is kept"],
  ...["answers leave the others alone", "a payment of the bill before", "nothing was owed"],
]
const anyCheck = fc.record({
  who: fc.constantFrom<Holder>("bank", "bank", "bank", "card", "card", "cash", "savings", "loan"),
  /** Which of the rows the app is wrong about, and what else has changed. */
  wrong: fc.array(fc.boolean(), { minLength: 8, maxLength: 8 }),
  noise: fc.oneof(
    { weight: 3, arbitrary: fc.constant(0) },
    { weight: 3, arbitrary: fc.integer({ min: -400, max: 400 }) },
    fc.integer({ min: -12_000, max: 12_000 }),
  ),
  /** What is said of each row: the truth as drawn, whatever, or nothing at all. */
  says: fc.constantFrom("truth", "truth", "anything", "nothing"),
  answers: fc.array(fc.boolean(), { minLength: 8, maxLength: 8 }),
  before: fc.array(fc.boolean(), { minLength: 8, maxLength: 8 }),
  withdrawal: fc.boolean(),
  isUndone: fc.boolean(),
})
type AnyCheck = typeof anyCheck extends fc.Arbitrary<infer T> ? T : never

/** The figure that the account would show, had the app been wrong about some of its rows. */
function figureFor(world: PlainWorld, { who, wrong, noise }: AnyCheck): number {
  const now = timePassed(world)
  const known = holds(now, names[who])
  // Every row that there could be, whatever has to be answered.
  const rows = rowsToAnswer(world, names[who], known).toSorted((a, b) =>
    nameOf(a) < nameOf(b) ? -1 : 1,
  )
  const off = rows
    .filter((_, index) => wrong[index] === true)
    .reduce((sum, { happened, change }) => sum + (happened ? -change : change), 0)
  return known + off + noise
}

describe("the real figure of an account, in any household", () => {
  it("does what the plain version does, and what is promised", time, async ({ annotate }) => {
    const seen = new Map<string, number>()
    const count = (what: string, is = true) => is && seen.set(what, (seen.get(what) ?? 0) + 1)
    await fc.assert(
      fc.property(
        anyWorld,
        fc.array(anyCheck, { minLength: 1, maxLength: 3 }),
        // Whether the job has settled what is over, or it is a few minutes past midnight.
        fc.boolean(),
        async (first, checks, jobRan) => {
          const app = await openMoney(startOfWorld(first))
          app.clock.now = momentOf(first) - 60_000
          if (jobRan) await runJob(app)
          // The job settles so many at a time. One by one it comes to the same as all at once.
          const start = await app.snapshot()
          expect(settledIn(start, app.clock.now, 1), "one by one").toEqual(
            settledIn(start, app.clock.now),
          )
          let world = jobRan ? timePassed(first) : first
          const isAllStored = jobRan
          expect(await stored(app), "the household").toEqual(plainShown(world))
          for (const one of checks) {
            app.clock.now = momentOf(world)
            const { who, says, isUndone } = one
            const name = names[who]
            const figure = figureFor(world, one)
            const snapshot = await app.snapshot()
            const about = { accountId: idOf(name), amount: figure * 100 }

            const wanted = rowsToAnswer(world, name, figure)
            const rows = rowsFor(snapshot, about.accountId, about.amount)
            expect(
              rows.map(({ name, due, amount, change, happened, mustAnswer, asksAbout }) => ({
                ...{ name, due, amount: amount / 100, change: change / 100, happened },
                ...{ must: mustAnswer, asks: asksAbout?.name ?? null },
              })),
              "the rows",
            ).toEqual(wanted)

            const said = wanted.map((row, index) => {
              const { happened, must } = row
              const isWrong = one.wrong[index] === true
              if (says === "truth") return isWrong ? !happened : happened
              if (says === "anything") return one.answers[index] === true
              return must ? null : happened
            })
            const answers: PlainAnswers = {
              happened: Object.fromEntries(
                wanted.map((row, index) => [nameOf(row), said[index] ?? row.happened]),
              ),
              before: Object.fromEntries(
                wanted.map((row, index) => [nameOf(row), one.before[index] === true]),
              ),
              withdrawal: one.withdrawal,
            }
            const input: CheckInput = {
              ...{ id: newId(), date: today, ...about, missedWithdrawal: null },
              expected: expectedOn(snapshot, about.accountId),
              rows: rows.flatMap(({ key, change, otherId, happened: was, asksAbout }, index) => {
                const happened = said[index] ?? null
                if (happened === null) return []
                const isAsked = happened !== was && asksAbout !== null
                const beforeOther = isAsked ? one.before[index] === true : null
                return [{ key, change, otherId, was, happened, beforeOther }]
              }),
            }
            const known = { now: app.clock.now, idFor: (key: string) => `new ${key}` }
            if (said.includes(null)) {
              expect(afterCheck(snapshot, input, known)).toBe("unanswered")
              count("unanswered")
              continue
            }

            const plain = plainCheck(world, name, figure, answers)
            const preview = afterCheck(snapshot, input, known)
            if (typeof preview === "string") throw new Error(preview)
            const offered = preview.withdrawal && {
              to: preview.withdrawal.name,
              amount: preview.withdrawal.amount / 100,
            }
            expect(offered, "the withdrawal").toEqual(plain.offered)
            const { withdrawal } = preview
            const isTaken = withdrawal !== null && one.withdrawal
            const whole: CheckInput = {
              ...input,
              missedWithdrawal: isTaken
                ? { accountId: withdrawal.accountId, amount: withdrawal.amount }
                : null,
            }
            const promised = afterCheck(snapshot, whole, known)
            if (typeof promised === "string") throw new Error(promised)
            expect(promised.check.gap / 100, "the gap").toBe(plain.gap)

            const [were, shownBefore] = [await tablesOf(app), await stored(app)]
            const { changeId } = await app.checkBalance(whole)
            const now = await stored(app)
            expect(now, "after the check").toEqual(plainShown(plain.world))
            const after = await app.snapshot()
            const rowsNow = await app.rows("transactions")
            const amountOf = (id: string | null) =>
              [
                ...promised.acts.flatMap((act) => ("entry" in act ? [act.entry] : [])),
                ...rowsNow,
              ].find((entry) => entry.id === id)?.amount
            expect(appShown(promised.snapshot, amountOf), "what the sheet showed").toEqual(now)

            // A payment that was assumed never stands beside one that somebody made for its bill.
            const madeOn = promised.acts.flatMap((act) =>
              act.do === "pay" && act.entry.toAccountId === idOf(names.card)
                ? [act.entry.date]
                : [],
            )
            for (const act of promised.acts) {
              if (act.do !== "keep") continue
              const [facts] = snapshot.cards
              const kept = facts?.bills.find(({ dueDate }) => dueDate === act.entry.date)
              if (kept === undefined) throw new Error("a payment for no bill")
              const { statementDate, endsOn } = kept
              const beside = madeOn.filter((date) => date > statementDate && date <= endsOn)
              expect(beside, "beside an assumed payment").toEqual([])
            }

            // Nobody hears of a payment that the app takes as made because of an answer about another.
            const [assumedThen, assumedNow] = [snapshot, promised.snapshot].map(
              (some) => withTimePassed(some, known.now).assumed,
            )
            const billsSpokenOf = wanted.filter(
              (row, index) => row.name === names.card && said[index] !== row.happened,
            )
            for (const entry of assumedNow ?? []) {
              if (entry.toAccountId !== idOf(names.card) || entry.itemId !== null) continue
              if (billsSpokenOf.some(({ due }) => due === entry.date)) continue
              const before = assumedThen?.find(({ id }) => id === entry.id)?.amount ?? 0
              expect(entry.amount, "a payment of a bill").toBeLessThanOrEqual(before)
            }

            // The three promises, without the help of the plain version.
            expect(now.holds[name]).toBe(figure)
            const answered = wanted.filter((row, index) => said[index] !== row.happened)
            const spokenOf = rows.filter((row, index) => said[index] !== row.happened)
            // A payment of a loan that found nothing to pay is skipped with a check of that loan, or
            // with an answer about another payment of it.
            const skipped = Object.keys(now.plans).filter(
              (plan) => now.plans[plan] === "skipped" && shownBefore.plans[plan] !== "skipped",
            )
            const loan = idOf(names.loan)
            const isAboutLoan = who === "loan" || spokenOf.some(({ otherId }) => otherId === loan)
            const mayBeSkipped = world.plans.filter(
              ({ to, due }) => isAboutLoan && to === names.loan && due < today,
            )
            expect(mayBeSkipped.map((plan) => plan.name)).toEqual(expect.arrayContaining(skipped))
            const isSkipped = ({ itemId }: { itemId: string }) =>
              skipped.some((plan) => idOf(plan) === itemId)
            if (answered.length === 0 && !isTaken) {
              const { checks: added, ...others } = await tablesOf(app)
              const { checks: older, ...before } = were
              // Any change stores what the job would have, so it says nothing before the job ran.
              const [stand, stood] = [others, before].map((one) => ({
                ...one,
                settlements: one.settlements.filter((settlement) => !isSkipped(settlement)),
              }))
              if (isAllStored) expect(stand, "nothing but one check").toEqual(stood)
              expect(added.length - older.length).toBe(1)
              // Whatever is planned or was paid, also once the job has run.
              const [then, later] = [snapshot, after].map((some) => {
                const { holds, plans, taken } = appShown(
                  withTimePassed(some, known.now),
                  () => undefined,
                )
                const others = Object.entries(plans).filter(([plan]) => !skipped.includes(plan))
                return { holds: { ...holds, [name]: null }, others, taken }
              })
              expect(later, "the rest").toEqual(then)
              count("untouched")
            }
            // Also with answers: an account that none of them was about holds what it held.
            const [held, holdsNow] = [snapshot, after].map(
              (some) => appShown(withTimePassed(some, known.now), () => undefined).holds,
            )
            const quiet = all.filter(
              (other) =>
                other !== name &&
                !(isTaken && other === withdrawal.name) &&
                !spokenOf.some(({ otherId }) => otherId === idOf(other)),
            )
            // But a payment that somebody says was made gives back the one that the app took for made,
            // of a bill that it can pay.
            const confirmedOn = promised.acts.flatMap((act) =>
              act.do === "pay" && !act.entry.assumed && act.entry.toAccountId === idOf(names.card)
                ? [act.entry.date]
                : [],
            )
            const isReplaced = (entry: Entry) =>
              snapshot.cards.some((facts) => {
                const bill = facts.bills.find(({ dueDate }) => dueDate === entry.date)
                return (
                  isGuess(entry, facts) &&
                  bill !== undefined &&
                  confirmedOn.some((day) => day <= bill.endsOn)
                )
              })
            const paidByNow = [
              ...(assumedNow ?? []),
              ...promised.acts.flatMap((act) => (act.do === "keep" ? [act.entry] : [])),
            ]
            const readOn = world.accounts[names.bank]?.read.day ?? today
            const givenBack = (assumedThen ?? [])
              .filter(isReplaced)
              .filter(({ date }) => date >= readOn)
              .reduce((sum, { id, amount }) => {
                return sum + amount - (paidByNow.find((entry) => entry.id === id)?.amount ?? 0)
              }, 0)
            for (const other of quiet) {
              const more = other === names.bank ? givenBack / 100 : 0
              expect(holdsNow?.[other], other).toBe((held?.[other] ?? Number.NaN) + more)
            }
            count("answers leave the others alone", spokenOf.length > 0)
            const revision = await app.revision()
            await app.checkBalance(whole)
            expect(await app.revision(), "the same request again").toBe(revision)

            count("nothing was owed", skipped.length > 0)
            count("withdrawal", isTaken)
            count(
              "asks for the other account",
              wanted.some(({ asks }) => asks !== null),
            )
            count(
              "a bill",
              answered.some((row) => row.name === names.card && !row.happened),
            )
            count(
              "a bill opened again",
              answered.some((row) => row.name === names.card && row.happened),
            )
            count(
              "a date",
              answered.some((row) => row.name !== names.card && !row.happened),
            )
            count(
              "a date opened again",
              answered.some((row) => row.name !== names.card && row.happened),
            )
            count("two or more", answered.length > 1)
            count(
              "a payment of the bill before",
              promised.acts.some(
                (act) =>
                  act.do === "pay" &&
                  madeOn.some((day) => day === act.entry.date && day < "2026-12-01"),
              ),
            )
            count(
              "a bill that nobody spoke of stays open",
              promised.acts.filter(({ do: act }) => act === "reopen-bill").length >
                answered.filter((row) => row.name === names.card && row.happened).length,
            )
            count(
              "a payment is kept",
              promised.acts.some(({ do: act }) => act === "keep"),
            )
            if (isUndone) {
              await app.undo({ changeId })
              expect(await stored(app), "taken back").toEqual(plainShown(world))
              count("undone")
            } else world = plain.world
          }
        },
      ),
      { numRuns: runs },
    )
    await annotate(JSON.stringify(Object.fromEntries(seen)))
    const wanted = runs < 2_000 ? often : [...often, ...rarely]
    expect(wanted.filter((what) => !seen.has(what))).toEqual([])
  })
})
