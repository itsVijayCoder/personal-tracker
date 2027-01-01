import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { addDays, type DateKey } from "../../src/shared/date"
import { AppError } from "../../src/shared/errors"
import { newId } from "../../src/shared/id"
import { cardBills, withoutOldDays } from "../../src/modules/money/domain/card-bills"
import { afterCheck } from "../../src/modules/timeline/domain"
import { idOf } from "../fixtures/lists"
import { expectedOn, rowsFor } from "../helpers/check-balance"
import { expectTooLate } from "../helpers/too-late"
import { type MoneyApp, openMoney } from "../memory/money-app"
import { cases, time } from "../properties/check-rows"
import { factsOf } from "./facts-of"
import { plainCard } from "./plain-card"
import { type Played, runJob, shown, startOf, teller } from "./play"
import type { Step } from "./stories"

/*
 * Anything that people and the job can do with a card, in any order. What comes out has to be what
 * the plain version makes of the facts alone, as if each had been typed once and right away.
 */

const card = "Everyday card"
const rupees = fc.integer({ min: 1, max: 40 }).map((some) => some * 100)
const back = fc.oneof(fc.nat(8), fc.nat(30))
const names = ["shoes", "one", "two", "three", "four", "five", "six"] as const
const which = fc.nat(5)

const anyAct = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record({ act: fc.constant("on"), later: fc.integer({ min: 1, max: 14 }) }),
  },
  { weight: 2, arbitrary: fc.record({ act: fc.constant("job") }) },
  {
    weight: 5,
    arbitrary: fc.record({
      ...{ act: fc.constant("type"), type: fc.constantFrom("buy", "refund", "pay", "other") },
      ...{ amount: rupees, back },
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      ...{ act: fc.constant("fix"), which, amount: rupees, back: fc.option(back) },
      forBill: fc.option(fc.boolean(), { nil: undefined }),
    }),
  },
  { weight: 2, arbitrary: fc.record({ act: fc.constant("remove"), which }) },
  { weight: 1, arbitrary: fc.record({ act: fc.constant("not out"), bill: fc.nat(1) }) },
  {
    weight: 1,
    arbitrary: fc.record({ act: fc.constant("statement"), bill: fc.nat(1), amount: rupees }),
  },
  // What somebody does to an assumed payment.
  { weight: 2, arbitrary: fc.record({ act: fc.constant("remove guess") }) },
  { weight: 2, arbitrary: fc.record({ act: fc.constant("correct guess"), amount: rupees }) },
  { weight: 2, arbitrary: fc.record({ act: fc.constant("undo") }) },
  // The real figure of the card or the bank, with an answer for each bill that it may be about.
  {
    weight: 3,
    arbitrary: fc.record({
      ...{ act: fc.constant("check"), of: fc.constantFrom("card", "bank") },
      off: fc.oneof(fc.constant(0), fc.integer({ min: -40, max: 40 })).map((some) => some * 100),
      happened: fc.array(fc.boolean(), { minLength: 3, maxLength: 3 }),
      heldByOther: fc.boolean(),
    }),
  },
)
type Act = typeof anyAct extends fc.Arbitrary<infer T> ? T : never
const anyActs = fc.array(anyAct, { minLength: 6, maxLength: 16, size: "max" })

/**
 * Found by chance: a payment goes to the day of a statement that was confirmed before. So it is of
 * the next bill, and what is assumed for the one before comes back.
 */
const typedAfterItsStatement: Act[] = [
  { act: "statement", bill: 0, amount: 800 },
  { act: "on", later: 10 },
  { act: "on", later: 10 },
  { act: "type", type: "pay", amount: 2500, back: 5 },
  { act: "on", later: 13 },
  { act: "statement", bill: 1, amount: 2500 },
  { act: "fix", which: 1, amount: 1900, back: 17, forBill: true },
]

/** Found by chance: the same amount confirmed again, once something of that day was typed. */
const confirmedAgain: Act[] = [
  { act: "on", later: 10 },
  { act: "on", later: 14 },
  { act: "statement", bill: 1, amount: 1300 },
  { act: "type", type: "buy", amount: 100, back: 8 },
  { act: "statement", bill: 1, amount: 1300 },
]

/** Found by a reader: the bill that a card was added with is confirmed again in the same way. */
const openingAgain: Act[] = [
  { act: "type", type: "pay", amount: 100, back: 15 },
  { act: "statement", bill: 0, amount: 3000 },
  { act: "on", later: 5 },
]
/** Found by chance: a payment not for the bill goes to the statement day, and stays in its time. */
const elseOnItsDay: Act[] = [
  { act: "type", type: "other", amount: 100, back: 0 },
  { act: "fix", which: 1, amount: 100, back: 15, forBill: undefined },
]
const addedWithBill = { card: { date: "2026-12-25", owed: 3000, billed: 3000 } } as const

/** The last day keeps the bill of 20 December among the last two. */
const lastDay: DateKey = "2027-02-20"
const firstDay: DateKey = "2026-12-22"

/** What is always so, whatever anybody did. */
async function alwaysHolds(app: MoneyApp, now: Played) {
  const rows = (await app.rows("transactions")).filter(({ kind }) => kind === "move")
  const { cards, today } = await app.snapshot()
  for (const facts of cards) {
    // What is older than the two bills can be left out of the facts, whatever day is asked for.
    for (const day of [today, addDays(today, 12), addDays(today, 40)]) {
      expect(cardBills(withoutOldDays(facts), day), "bills").toEqual(cardBills(facts, day))
    }
  }
  const looks = (await app.rows("balanceChecks")).filter(({ ofStatement }) => ofStatement)
  /** What was typed after the statement of its own day was not on it, so it is of the day after. */
  const dayOnCard = ({ date, enteredAt, toBeforeCheck }: (typeof rows)[number]): DateKey =>
    looks.some((look) => look.date === date && enteredAt > look.checkedAt) && !toBeforeCheck
      ? addDays(date, 1)
      : date
  for (const { statementDate, dueDate, endsOn } of cards[0]?.bills ?? []) {
    const guesses = rows.filter(({ assumed, date }) => assumed && date === dueDate)
    expect(guesses.length, "one assumed payment for a bill").toBeLessThanOrEqual(1)
    const isPaid = rows
      .filter(({ assumed, notForBill }) => !assumed && !notForBill)
      .map(dayOnCard)
      .some((day) => day > statementDate && day <= endsOn)
    expect(isPaid && guesses.length > 0, "assumed beside a real payment").toBe(false)
  }
  const dues = (await app.rows("cardStatements")).map(({ dueDate }) => dueDate)
  const isKept = rows.every(({ assumed, date }) => !assumed || dues.includes(date))
  expect(isKept, "the days of every bill that was taken as paid").toBe(true)
  expect(now.left === 0 || now.left <= 0 - now.card, "more left than is owed").toBe(true)
}

/** The facts that something leaves, and what Undo asks for. */
interface Done {
  steps: readonly Step[]
  changeId: string | null
}

/** Does what somebody drew, and says which facts it leaves. Null when it cannot be done. */
function actorFor(app: MoneyApp, from: DateKey) {
  const tell = teller(app)
  let today: DateKey = "2027-01-04"
  let typed = 0
  const present = new Set<string>(["shoes"])
  interface Last {
    changeId: string
    revision: number
    without: readonly Step[]
    were: ReadonlySet<string>
  }
  let last: Last | null = null
  const dayBack = (days: number) => {
    const day = addDays(today, -days)
    return day < from ? from : day
  }
  /** An older one had nothing on it. What was assumed for it would be a fact by the end. */
  const bills = async () =>
    ((await app.snapshot()).cards[0]?.bills ?? []).filter(
      ({ statementDate }) => statementDate >= "2026-12-20",
    )
  const guess = async () => {
    const dues = (await bills()).map(({ dueDate }) => dueDate)
    return (await app.rows("transactions")).findLast(
      ({ assumed, date }) => assumed && dues.includes(date),
    )
  }

  async function stepFor(act: Act): Promise<Step | null> {
    switch (act.act) {
      case "on": {
        const day = addDays(today, act.later)
        if (day > lastDay) return null
        today = day
        return { on: day }
      }
      case "job":
        return { job: true }
      case "type": {
        const name = names[++typed]
        if (name === undefined) return null
        return { type: act.type, name, amount: act.amount, date: dayBack(act.back) }
      }
      case "fix": {
        const name = [...present][act.which]
        if (name === undefined) return null
        const { amount, back: days, forBill } = act
        const row = (await app.rows("transactions")).find(({ id }) => id === tell.idOf(name))
        return {
          ...{ fix: name, amount },
          ...(days !== null && { date: dayBack(days) }),
          ...(row?.kind === "move" && forBill !== undefined && { forBill }),
        }
      }
      case "remove": {
        const name = [...present][act.which]
        return name === undefined ? null : { remove: name }
      }
      case "not out": {
        const bill = (await bills()).at(act.bill)
        return bill === undefined ? null : { notOut: bill.statementDate }
      }
      case "statement": {
        const bill = (await bills()).at(act.bill)
        return bill === undefined ? null : { statement: bill.statementDate, amount: act.amount }
      }
      // These are no steps of a story, and are done elsewhere.
      case "correct guess":
      case "remove guess":
      case "check":
      case "undo":
        return null
    }
  }

  /** What somebody does to an assumed payment, and the fact that it is then. */
  async function touchGuess(act: Act): Promise<Done | null> {
    const row = await guess()
    if (row === undefined) return null
    const bill = (await bills()).find(({ dueDate }) => dueDate === row.date)
    if (bill === undefined) return null
    const { id, version, kind, accountId, toAccountId, date, note, categoryId } = row
    if (act.act === "remove guess") {
      const { changeId } = await app.removeEntry({ id, version })
      return { steps: [{ notOut: bill.statementDate }], changeId }
    }
    const name = names[++typed]
    if (act.act !== "correct guess" || name === undefined) return null
    const { changeId } = await app.saveEntry({
      ...{ id, version, kind, accountId, toAccountId, date, note, categoryId },
      ...{ amount: act.amount * 100, beforeCheck: false, toBeforeCheck: false },
    })
    // Saved as it was, it is still what the app assumed.
    if (changeId === null) return null
    tell.call(name, id)
    return { steps: [{ type: "pay", name, amount: act.amount, date }], changeId }
  }

  async function doneBy(act: Act): Promise<Done | null> {
    if (act.act === "check") {
      // Nothing happens twice in the same moment.
      await tell({ on: today })
      return checkFigure(act)
    }
    if (act.act === "remove guess" || act.act === "correct guess") return touchGuess(act)
    const step = await stepFor(act)
    return step && { steps: [step], changeId: (await tell(step)).changeId }
  }

  /** What somebody reads and answers, and the facts that it leaves. */
  async function checkFigure({ of, off, happened, heldByOther }: Act & { act: "check" }) {
    const snapshot = await app.snapshot()
    const accountId = idOf(of === "card" ? card : "Main bank")
    const held = snapshot.accounts.find(({ account }) => account.id === accountId)?.balance ?? 0
    const amount = held + off * 100
    const rows = rowsFor(snapshot, accountId, amount).map((row, index) => {
      const said = happened[index] === true
      const isAsked = said !== row.happened && row.asksAbout !== null
      const { key, change, otherId, happened: was } = row
      const beforeOther = isAsked ? heldByOther : null
      return { key, change, otherId, was, happened: said, beforeOther }
    })
    const date = snapshot.today
    const expected = expectedOn(snapshot, accountId)
    const input = { id: newId(), accountId, date, amount, expected, rows, missedWithdrawal: null }
    const after = afterCheck(snapshot, input, { now: app.clock.now, idFor: () => newId() })
    if (typeof after === "string") throw new Error(after)
    const steps: Step[] = []
    for (const one of after.acts) {
      if (one.do === "reopen-bill") steps.push({ notOut: one.statementDate })
      else if (one.do !== "reopen-date" && one.do !== "skip-date") {
        const { amount: paid, date, beforeCheck, toBeforeCheck } = one.entry
        const name = names[++typed]
        if (name === undefined) return null
        const checked = {
          ...(beforeCheck && ({ bank: true } as const)),
          ...(toBeforeCheck && ({ card: true } as const)),
        }
        steps.push({ type: "pay", name, amount: paid / 100, date, checked })
      }
    }
    const { changeId } = await app.checkBalance(input)
    const figure = amount / 100
    const look: Step =
      of === "card" ? { check: { day: date, amount: 0 - figure } } : { bankHolds: figure }
    // The payments that it stored are named after those that it promised.
    const known = new Set([...present].map((name) => tell.idOf(name)))
    const rowsNow = (await app.rows("transactions")).filter(
      ({ id, kind, assumed }) => kind === "move" && !assumed && !known.has(id),
    )
    for (const step of steps) {
      if (!("type" in step)) continue
      const row = rowsNow.find(
        ({ date, amount }) => date === step.date && amount === step.amount * 100,
      )
      if (row !== undefined) tell.call(step.name, row.id)
    }
    return { steps: [...steps, look], changeId }
  }

  return async (act: Act, steps: readonly Step[]): Promise<readonly Step[] | null> => {
    if (act.act === "undo") {
      const one = last
      last = null
      if (one === null) return null
      if (one.revision !== (await app.revision())) {
        await expectTooLate(app, one)
        return null
      }
      await app.undo(one)
      present.clear()
      for (const name of one.were) present.add(name)
      return one.without
    }
    const were = new Set(present)
    const done = await doneBy(act)
    if (done === null) return null
    for (const step of done.steps) {
      if ("type" in step) present.add(step.name)
      if ("remove" in step) present.delete(step.remove)
      // Time goes on, and the last thing can still be taken back while the job has stored nothing.
      if (last !== null && "on" in step) last = { ...last, without: [...last.without, step] }
    }
    const { changeId } = done
    if (changeId !== null) last = { changeId, revision: await app.revision(), without: steps, were }
    return [...steps, ...done.steps]
  }
}

describe("a card after anything that people and the job do", () => {
  it("is what the plain version makes of the facts", time, async ({ annotate }) => {
    const kinds = ["type", "fix", "remove", "not out", "statement", "remove guess", "undo", "check"]
    const seen = new Map<string, number>()
    const count = (what: string) => seen.set(what, (seen.get(what) ?? 0) + 1)
    await fc.assert(
      fc.property(anyActs, fc.boolean(), async (acts, isAddedWithBill) => {
        const begins: Step = { on: "2027-01-04" }
        const story = {
          steps: [begins] as readonly Step[],
          ...(isAddedWithBill && { start: addedWithBill }),
        }
        const app = await openMoney(startOf(story))
        // What is typed for the day of that bill was not on it.
        const act = actorFor(app, isAddedWithBill ? "2026-12-20" : firstDay)
        let steps = story.steps
        await teller(app)(begins)
        for (const one of acts) {
          try {
            const now = await act(one, steps)
            if (now === null) continue
            steps = now
            count(one.act)
          } catch (error) {
            // Nothing was stored, so it is no fact.
            if (!(error instanceof AppError)) throw error
            count(`refused ${one.act}: ${error.message}`)
            continue
          }
          const { bank, card: held, assumed, left } = plainCard(factsOf({ ...story, steps }))
          const wanted = { bank, card: held, assumed: assumed.map(({ amount }) => amount), left }
          const now = shown(await app.snapshot())
          expect(now, JSON.stringify(steps)).toEqual(wanted)
          if (one.act !== "on") await alwaysHolds(app, now)
        }
        await runJob(app)
        const revision = await app.revision()
        await runJob(app)
        expect(await app.revision()).toBe(revision)
        const { bank, card: held } = plainCard(factsOf({ ...story, steps }))
        expect((await app.account("Main bank")).balance).toBe(bank * 100)
        expect((await app.account(card)).balance).toBe(held * 100)
      }),
      {
        numRuns: Math.ceil(cases / 20),
        examples: [
          [typedAfterItsStatement, false],
          [confirmedAgain, false],
          [openingAgain, true],
          [elseOnItsDay, true],
        ],
      },
    )
    await annotate(JSON.stringify(Object.fromEntries(seen)))
    // Each kind has to come up, or the comparison says little.
    expect(kinds.filter((kind) => (seen.get(kind) ?? 0) === 0)).toEqual([])
  })
})
