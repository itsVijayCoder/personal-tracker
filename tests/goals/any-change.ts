import * as fc from "fast-check"
import { expect, it } from "vitest"
import { findCards } from "../../src/modules/decisions/domain"
import { debtOf, payingBack } from "../../src/modules/timeline/domain"
import { addDays } from "../../src/shared/date"
import { newId } from "../../src/shared/id"
import { runJob } from "../card-bills/play"
import { idOf } from "../fixtures/lists"
import { plannedOnClosed } from "../helpers/on-closed"
import { type MoneyApp, openMoney } from "../memory/money-app"
import { cases } from "../properties/check-rows"
import {
  type Act,
  anyHousehold,
  type FromGoals,
  isRefusal,
  plainOf,
  questionIn,
  safeBothWays,
  type Send,
  sendFor,
  share,
  today,
  untilStored,
} from "./households"
import type { PlainGoals } from "./plain-goals"

/*
 * Any household with goals, and somebody who does anything to it. The goals never hold money that is
 * not there, unless the job had to store the truth, and then the lists say by how much.
 */

/** The files that run this, side by side. Together they have all the cases. */
const files = 5
/** Each case is several changes of a whole household, and every one is looked at as a whole. */
const most = 2000
const each = Math.ceil(cases / files)
const parts = Array.from({ length: Math.ceil(each / most) }, (_, index) => index + 1)
const runs = Math.ceil(each / parts.length)
/** One takes 20 ms, and three times that on a busy computer. */
const time = { timeout: 10_000 + runs * 150 }
/** What has to come up, or the test says little. */
const often = [
  ...[
    "add",
    "edit",
    "remove",
    "check",
    "type",
    "goal",
    "end",
    "give",
    "real",
    "too much",
    "even",
    "plan",
    "loan",
    "undo",
  ],
  ...["asked", "asked about several", "a wrong answer", "not answered", "undone", "emptied"],
  "short",
  ...["two at once", "too much by itself", "a goal keeps what it holds"],
  ...["pay off", "stop", "move the payment", "answer", "a card came back"],
  "ends what was planned",
]

interface Answers {
  says: string
  shares: readonly number[]
}

const sumsOf = ({ goals }: PlainGoals) =>
  Object.fromEntries(Object.entries(goals).map(([id, { sum }]) => [id, sum]))
const taken = (sums: Record<string, number>, answer: FromGoals) =>
  Object.fromEntries(
    Object.entries(sums).map(([id, sum]) => [
      id,
      sum - (answer.find(({ goalId }) => goalId === id)?.amount ?? 0),
    ]),
  )

/** The lists say what the plain version does: also of a goal that is short, and by how much. */
async function agree(app: MoneyApp): Promise<PlainGoals> {
  const plain = await plainOf(app)
  const { goals, setAside, accounts } = await app.lists()
  expect(await plannedOnClosed(app), "planned on an account that is closed").toEqual([])
  const said = goals.map(({ id, holds, short }) => [id, { holds, short }])
  const right = Object.entries(plain.goals).map(([id, { holds, short }]) => [id, { holds, short }])
  expect(Object.fromEntries(said), "what goals hold").toEqual(Object.fromEntries(right))
  expect(setAside, "what is set aside").toEqual({
    ...{ total: plain.total, free: plain.free, over: plain.over },
  })
  for (const [id, balance] of Object.entries(plain.balances)) {
    expect(accounts.find((one) => one.id === id)?.balance, "a balance").toBe(balance)
  }
  return plain
}

/** What is planned to pay back what is open that way, as ids and days. */
const planned = async (app: MoneyApp, balance: number) =>
  payingBack(await app.snapshot(), { id: idOf("Ravi"), balance }).map(({ item, due }) => [
    ...[item.id, due],
  ])
type Figures = Awaited<ReturnType<typeof figures>>

/** Nothing is open any more, nothing is left to pay it back, and what lends more stays. */
async function isEven(app: MoneyApp, before: Figures) {
  const { people } = await app.lists()
  expect(people.map(({ balance }) => balance)).toEqual([0])
  const [owed, owing] = [await planned(app, 1), await planned(app, -1)]
  const was = before.balances[idOf("Ravi")] ?? 0
  expect(was > 0 ? owed : owing, "still to be paid back").toEqual([])
  expect(was > 0 ? owing : owed, "to lend more").toEqual(was > 0 ? before.owing : before.owed)
}

const cardsOf = async (app: MoneyApp) => findCards(await app.home(), String).map(({ key }) => key)

/** What was corrected so far, but for what a new type of an account did. */
const corrections = async (app: MoneyApp) =>
  (await app.rows("goalCorrections"))
    .filter(({ keeps }) => !keeps)
    .map(({ id, goalId, amount }) => ({ id, goalId, amount }))

/** Every figure that Undo has to give back. */
async function figures(app: MoneyApp) {
  const { goals, setAside, accounts, people } = await app.lists()
  const held = (all: readonly { id: string; balance: number }[]) =>
    Object.fromEntries(all.map(({ id, balance }) => [id, balance]))
  const { safe } = await safeBothWays(app)
  return {
    goals: goals.map(({ id, holds, short, ended, target }) => {
      return { id, holds, short, ended, target }
    }),
    ...{ setAside, balances: held([...accounts, ...people]), safe: safe.amount },
    ...{ sums: sumsOf(await plainOf(app)), month: (await app.month({})).totals },
    ...{ owed: await planned(app, 1), owing: await planned(app, -1) },
    debt: debtOf(await app.snapshot()),
  }
}

/** Tries its share of the cases, in parts that stay far from the limit of time. */
export function tryHouseholds() {
  it.for(parts)("goals never hold what is not there (%i)", time, async (_, { annotate }) => {
    const seen = new Map<string, number>()
    const count = (what: string, is = true) => is && seen.set(what, (seen.get(what) ?? 0) + 1)

    /** Does one thing as a screen would, and looks at everything that it came to. */
    async function doOne(
      app: MoneyApp,
      send: Send,
      { says, shares }: Answers,
      about: string,
    ): Promise<{ changeId: string | null } | null> {
      const before = await agree(app)
      const known = new Set((await corrections(app)).map(({ id }) => id))
      const revision = await app.revision()
      const goes = (fromGoals?: FromGoals) =>
        send(fromGoals).then(
          ({ changeId }) => ({ changeId, asks: null, answer: fromGoals ?? [], isRefused: false }),
          (error: unknown) => {
            const asks = questionIn(error)
            if (asks === null && !isRefusal(error)) throw error
            return { changeId: null, asks, answer: [], isRefused: asks === null }
          },
        )
      let result = await goes()
      const { asks } = result
      if (asks !== null) {
        count("asked")
        const holding = asks.goals.filter(({ holds }) => holds > 0)
        count("asked about several", holding.length > 1)
        expect(asks.over, "asked about nothing").toBeGreaterThan(before.over)
        expect(await app.revision(), "stored before the answer").toBe(revision)
        if (says === "nothing") {
          count("not answered")
          expect(await plainOf(app)).toEqual(before)
          return null
        }
        const right = share(asks, shares)
        if (says === "wrong") {
          count("a wrong answer")
          const [first, ...rest] = right
          if (first === undefined) throw new Error("asked about nothing")
          const wrong = [
            [{ ...first, amount: first.amount + 1 }, ...rest],
            rest,
            [first, ...right],
            [...right, { goalId: newId(), amount: 1 }],
          ]
          for (const answer of wrong) {
            const again = await goes(answer)
            expect(again.asks, "the same question again").toEqual(asks)
            expect(await app.revision(), "stored a wrong answer").toBe(revision)
          }
        }
        result = await goes(right)
        expect(result.asks, "a right answer").toBeNull()
        if (about === "undo" && result.isRefused) {
          // What was undone here is not the last thing, and something else has changed since.
          expect(await plainOf(app)).toEqual(before)
          return null
        }
        expect(await app.revision(), "nothing was stored").toBe(revision + 1)
      }
      const after = await agree(app)
      if (asks !== null) {
        expect(after.over, "after the answer").toBe(0)
        const said = Object.fromEntries(asks.goals.map(({ id, holds }) => [id, holds]))
        const now = Object.fromEntries(asks.goals.map(({ id }) => [id, after.goals[id]?.holds]))
        expect(now, "what each goal holds then").toEqual(taken(said, result.answer))
      } else expect(after.over, "nobody was asked").toBeLessThanOrEqual(before.over)
      if (about !== "undo" && about !== "give") {
        const own = (await corrections(app)).filter(({ id }) => !known.has(id))
        const answer = result.answer.map(({ goalId, amount }) => ({ goalId, amount: -amount }))
        expect(
          own.map(({ goalId, amount }) => ({ goalId, amount })),
          "corrected, and nobody said so",
        ).toEqual(expect.arrayContaining(answer))
        expect(own.length, "corrected, and nobody said so").toBe(answer.length)
      }
      if (about === "type" && (await app.revision()) !== revision) {
        count("a goal keeps what it holds", Object.keys(after.goals).length > 0)
        expect(sumsOf(after), "another type").toEqual(taken(sumsOf(before), result.answer))
      }
      return { changeId: result.changeId }
    }

    await fc.assert(
      fc.property(anyHousehold, async ({ start, steps }) => {
        const app = await openMoney(start)
        app.clock.today = today
        await runJob(app)
        const done: string[] = []
        for (const step of steps) {
          app.clock.now += 60_000
          if (step.step === "days") {
            const before = await agree(app)
            app.clock.now += step.days * 86_400_000
            app.clock.today = addDays(app.clock.today, step.days)
            await runJob(app)
            count("too much by itself", (await agree(app)).over > before.over)
          } else if (step.step === "two") {
            const before = await agree(app)
            const sends = await Promise.all(step.acts.map((one: Act) => sendFor(app, one, done)))
            count("two at once")
            await Promise.all(
              sends.map(async (one, index) => {
                if (one !== null) await untilStored(one.send, step.answers[index]?.shares ?? [])
              }),
            )
            expect((await agree(app)).over, "two at once").toBeLessThanOrEqual(before.over)
          } else {
            const { act, answer, undone, then } = step
            const one = await sendFor(app, act, done)
            if (one === null) continue
            const before = await figures(app)
            const revision = await app.revision()
            const result = await doOne(app, one.send, answer, one.about)
            count(one.about, (await app.revision()) !== revision)
            if (one.about === "even" && result !== null && result.changeId !== null) {
              await isEven(app, before)
              count("ends what was planned", before.owed.length + before.owing.length > 0)
            }
            if (result === null || result.changeId === null) continue
            if (one.answered !== undefined) {
              expect(await cardsOf(app), "asked again at once").not.toContain(one.answered)
            }
            const { changeId } = result
            done.push(changeId)
            if (one.says !== undefined) {
              expect(sumsOf(await plainOf(app)), "what somebody said").toMatchObject(one.says)
            }
            const [was, now] = [before, await figures(app)]
            const shortIn = ({ goals }: Figures) => goals.filter(({ short }) => short > 0)
            count(
              "emptied",
              shortIn(now).some(({ id }) => !shortIn(was).some((it) => it.id === id)),
            )
            count("short", shortIn(was).length > 0)
            if (one.about === "give") {
              for (const { id } of shortIn(was)) {
                const then = now.goals.find((goal) => goal.id === id)
                count("short and starts from nothing", then?.short === 0 && then.holds === 0)
                count("short and is given some", (then?.holds ?? 0) > 0)
              }
            }
            if (!undone) continue
            done.pop()
            app.clock.now += 1_000
            const again = await doOne(
              app,
              (fromGoals) => app.undo({ changeId, ...(fromGoals && { fromGoals }) }),
              then,
              "undo",
            )
            // What was too much before is so again, and that is asked about.
            count("Undo of an answer to the job", was.setAside.over > now.setAside.over)
            if (was.setAside.over > now.setAside.over) continue
            expect(again, "Undo asked").not.toBeNull()
            expect(await figures(app), "taken back").toEqual(before)
            count("undone")
            if (one.answered !== undefined) {
              count("a card came back")
              expect(await cardsOf(app), "asked again after Undo").toContain(one.answered)
            }
          }
          const { safe, without } = await safeBothWays(app)
          expect(safe, "safe to spend").toEqual(without)
        }
      }),
      { numRuns: runs },
    )
    await annotate(JSON.stringify(Object.fromEntries(seen)))
    expect(often.filter((what) => !seen.has(what))).toEqual([])
  })
}
