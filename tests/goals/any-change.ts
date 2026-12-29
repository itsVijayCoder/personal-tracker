import * as fc from "fast-check"
import { expect, it } from "vitest"
import { debtOf, payingBack } from "../../src/modules/timeline/domain"
import { addDays } from "../../src/shared/date"
import { AppError } from "../../src/shared/errors"
import { newId } from "../../src/shared/id"
import { runJob } from "../card-bills/play"
import { idOf } from "../fixtures/lists"
import { type MoneyApp, openMoney } from "../memory/money-app"
import { cases } from "../properties/check-rows"
import {
  type Act,
  anyHousehold,
  type Asks,
  type FromGoals,
  plainOf,
  questionIn,
  safeBothWays,
  type Send,
  sendFor,
  share,
  today,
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
    "even",
    "plan",
    "loan",
    "undo",
  ],
  ...["asked", "asked about several", "a wrong answer", "not answered", "undone", "emptied"],
  ...["two at once", "too much by itself", "a goal keeps what it holds"],
  "ends what was planned",
]

interface Answers {
  says: string
  shares: readonly number[]
}

/** Codes of what a screen says no to. Anything else is a mistake. */
const isRefusal = (error: unknown) =>
  error instanceof AppError && ["rule", "conflict", "not_found"].includes(error.code)

const sumsOf = ({ goals }: PlainGoals) =>
  Object.fromEntries(Object.entries(goals).map(([id, { sum }]) => [id, sum]))
const taken = (sums: Record<string, number>, answer: FromGoals) =>
  Object.fromEntries(
    Object.entries(sums).map(([id, sum]) => [
      id,
      sum - (answer.find(({ goalId }) => goalId === id)?.amount ?? 0),
    ]),
  )

/** The lists say what the plain version does, and no goal holds less than nothing. */
async function agree(app: MoneyApp): Promise<PlainGoals> {
  const plain = await plainOf(app)
  const { goals, setAside, accounts } = await app.lists()
  expect(Object.fromEntries(goals.map(({ id, holds }) => [id, holds])), "what goals hold").toEqual(
    Object.fromEntries(Object.entries(plain.goals).map(([id, { holds }]) => [id, holds])),
  )
  expect(setAside, "what is set aside").toEqual({
    ...{ total: plain.total, free: plain.free, over: plain.over },
  })
  for (const [id, balance] of Object.entries(plain.balances)) {
    expect(accounts.find((one) => one.id === id)?.balance, "a balance").toBe(balance)
  }
  for (const { id, ended } of goals) {
    if (!ended) expect(plain.goals[id]?.sum, "below nothing").toBeGreaterThanOrEqual(0)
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

/** Every figure that Undo has to give back. */
async function figures(app: MoneyApp) {
  const { goals, setAside, accounts, people } = await app.lists()
  const held = (all: readonly { id: string; balance: number }[]) =>
    Object.fromEntries(all.map(({ id, balance }) => [id, balance]))
  const { safe } = await safeBothWays(app)
  return {
    goals: goals.map(({ id, holds, ended, target }) => ({ id, holds, ended, target })),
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
      if (about === "type" && (await app.revision()) !== revision) {
        count("a goal keeps what it holds", Object.keys(after.goals).length > 0)
        expect(sumsOf(after), "another type").toEqual(taken(sumsOf(before), result.answer))
      }
      return { changeId: result.changeId }
    }

    /** Sends it again as the browser does, until it is stored, refused or asked about for good. */
    async function untilStored(send: Send, shares: readonly number[]): Promise<void> {
      let answer: FromGoals | undefined
      for (let turn = 0; turn < 8; turn++) {
        try {
          await send(answer)
          return
        } catch (error) {
          const asks: Asks | null = questionIn(error)
          if (asks !== null) answer = share(asks, shares)
          else if (isRefusal(error)) return
          else if (!(error instanceof AppError && error.code === "busy")) throw error
        }
      }
      throw new Error("it never came to an end")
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
            const { changeId } = result
            done.push(changeId)
            const [was, now] = [before, await figures(app)]
            const corrected = (await app.rows("goalCorrections")).filter(({ goalId, amount }) => {
              return amount > 0 && now.goals.some(({ id, holds }) => id === goalId && holds === 0)
            })
            count("emptied", corrected.length > 0)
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
