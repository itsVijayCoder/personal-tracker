import { describe, expect, it } from "vitest"
import type { EntryInput, FromGoal, GoalInput, GoalsQuestion } from "../../src/modules/money/domain"
import { questionIn } from "../../src/modules/money/domain"
import { AppError } from "../../src/shared/errors"
import { newId } from "../../src/shared/id"
import { runJob } from "../card-bills/play"
import { plainGoals } from "../goals/plain-goals"
import { rowsIn } from "../goals/households"
import {
  accountRow,
  categoryOf,
  checkRow,
  entryRow,
  goalRow,
  idOf,
  itemRow,
  startCategories,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { checkFor } from "../helpers/check-balance"
import type { MoneyApp } from "../memory/money-app"
import type { Start } from "../memory/world"
import { moneyWorlds, refusal } from "./money-worlds"

/*
 * Christmas Day 2026, with ₹10,000 in Savings: ₹7,000 as somebody read it on the 20th, and ₹3,000
 * moved there on the 22nd. What each case does takes away what the goals are made of.
 */

const today = "2026-12-25"
const [bank, savings, deposit] = [idOf("Main bank"), idOf("Savings"), idOf("Deposit")]
const [bike, trip] = [idOf("Bike"), idOf("Trip")]
const aside = { typeId: typeOf("Savings").id }
const [food, salary] = [categoryOf("Food").id, categoryOf("Salary").id]
const moved = { kind: "move", accountId: bank, toAccountId: savings, categoryId: null } as const
const back = { ...moved, accountId: savings, toAccountId: bank } as const

const monthly = { rule: { repeats: "month", every: 1, day: 26 }, startsOn: "2026-12-26" } as const
const start: Start = {
  accountTypes: startTypes,
  categories: startCategories,
  accounts: [
    accountRow("Main bank"),
    accountRow("Savings", { position: 1, ...aside }),
    accountRow("Deposit", { position: 2, ...aside, closedAt: 1 }),
    accountRow("Cash", { position: 3, typeId: typeOf("Cash").id }),
  ],
  balanceChecks: [
    checkRow("Main bank", 60_000_00),
    checkRow("Savings", 7_000_00),
    checkRow("Deposit", 0),
    checkRow("Cash", 300_00),
  ],
  transactions: [
    entryRow("Put by", { ...moved, amount: 3_000_00, date: "2026-12-22" }),
    // Went through the account that is closed since.
    entryRow("In", { ...moved, toAccountId: deposit, amount: 2_000_00, date: "2026-12-22" }),
    entryRow("Out", { ...back, accountId: deposit, amount: 2_000_00, date: "2026-12-23" }),
  ],
  items: [
    itemRow("Pocket money", {
      ...{ entryKind: "move", label: "move", ...back, ...monthly, amount: 1_500_00 },
    }),
    itemRow("Standing order", {
      ...{ entryKind: "move", label: "move", ...moved, ...monthly, amount: 800_00 },
    }),
  ],
}
const openings = (...all: number[]) =>
  all.map((opening, position) => goalRow(["Bike", "Trip"][position] ?? "", { opening, position }))

const newEntry = (change: Partial<EntryInput>): EntryInput => ({
  ...{ id: newId(), version: 0, ...moved, amount: 1_000_00, date: today, note: "" },
  ...{ goalId: null, beforeCheck: false, toBeforeCheck: false, ...change },
})
const newGoal = (name: string, change: Partial<GoalInput> = {}): GoalInput => ({
  ...{ id: idOf(name), version: 0, name, target: 1_00_000_00, monthly: null, ...change },
})

type Send = (fromGoals?: FromGoal[]) => Promise<{ changeId: string | null }>

/** The question that a request is answered with, or null when it was stored. */
const asked = (running: Promise<unknown>): Promise<GoalsQuestion | null> =>
  running.then(
    () => null,
    (error: unknown) => {
      if (error instanceof AppError && error.code === "goals") return questionIn(error.detail ?? {})
      throw error
    },
  )
const holds = async (app: MoneyApp) =>
  Object.fromEntries((await app.lists()).goals.map((goal) => [goal.name, goal.holds]))
const shortOf = async (app: MoneyApp) =>
  Object.fromEntries((await app.lists()).goals.map((goal) => [goal.name, goal.short]))
/** What the screens say, and that the slow version says the same. */
async function said(app: MoneyApp) {
  const { goals, setAside } = await app.lists()
  const plain = plainGoals(await rowsIn(app), app.clock.today)
  expect(setAside).toEqual({ total: plain.total, free: plain.free, over: plain.over })
  for (const { id, holds: own, short } of goals) {
    expect({ holds: own, short }).toMatchObject({
      ...{ holds: plain.goals[id]?.holds, short: plain.goals[id]?.short },
    })
  }
  return { holds: await holds(app), ...setAside }
}

/** The entry as its form would send it, with something changed. */
const edited = async (app: MoneyApp, name: string, change: Partial<EntryInput>) => {
  const row = (await app.rows("transactions")).find(({ id }) => id === idOf(name))
  if (row === undefined) throw new Error(`no entry ${name}`)
  const { id, version, kind, accountId, toAccountId, amount, date, categoryId, goalId } = row
  const same = { id, version, kind, accountId, toAccountId, amount, date, categoryId, goalId }
  return newEntry({ ...same, ...change })
}
const edit =
  (name: string, change: Partial<EntryInput>) =>
  async (app: MoneyApp): Promise<Send> => {
    const input = await edited(app, name, change)
    return (fromGoals) => app.saveEntry({ ...input, fromGoals })
  }
const remove =
  (name: string) =>
  async (app: MoneyApp): Promise<Send> => {
    const { id, version } = await edited(app, name, {})
    return (fromGoals) => app.removeEntry({ id, version, fromGoals })
  }
const add =
  (change: Partial<EntryInput>) =>
  (app: MoneyApp): Promise<Send> => {
    const input = newEntry(change)
    return Promise.resolve((fromGoals) => app.saveEntry({ ...input, fromGoals }))
  }
const typeNow = async (app: MoneyApp, name: string, type: string): Promise<Send> => {
  const { id, version, colour, counts } = await app.account(name)
  const { id: typeId, behaviour } = typeOf(type)
  const input = { id, version, name, colour, typeId, behaviour, opening: null, details: { counts } }
  return (fromGoals) => app.saveAccount({ ...input, fromGoals })
}
const checked = async (app: MoneyApp, amount: number): Promise<Send> => {
  // Neither has happened yet.
  const answers = { "Pocket money": false, "Standing order": false }
  const input = checkFor(await app.snapshot(), { accountId: savings, amount }, { answers })
  return (fromGoals) => app.checkBalance({ ...input, fromGoals })
}
/** Gives all that is free to the first goal, if there is one. */
const fill = async (app: MoneyApp) => {
  const { goals, setAside } = await app.lists()
  const [first] = goals
  if (first === undefined || setAside.free === 0) return
  const { id: goalId, holds: was } = first
  await app.correctGoals({ goals: [{ id: newId(), goalId, was, now: was + setAside.free }] })
}
/** Something that brings in money, all of which is then in a goal, and its Undo. */
const undoOf =
  (prepare: (app: MoneyApp) => Promise<Send>) =>
  async (app: MoneyApp): Promise<Send> => {
    const { changeId } = await (await prepare(app))()
    await fill(app)
    return (fromGoals) => app.undo({ changeId, fromGoals })
  }
const settledIn =
  (name: string) =>
  (app: MoneyApp): Promise<Send> =>
    Promise.resolve((fromGoals) =>
      app.settle({ itemId: idOf(name), date: "2026-12-26", result: "paid", fromGoals }),
    )

/** Everything that can leave the goals with more than there is, and by how much. */
const breaks: [string, number, (app: MoneyApp) => Promise<Send>][] = [
  ["money taken back", 2_000_00, add({ ...back, amount: 2_000_00 })],
  [
    "something paid straight from savings",
    500_00,
    add({ kind: "out", accountId: savings, toAccountId: null, categoryId: food, amount: 500_00 }),
  ],
  ["another amount", 2_000_00, edit("Put by", { amount: 1_000_00 })],
  ["a day before the balance was read", 3_000_00, edit("Put by", { date: "2026-12-18" })],
  ["another kind", 3_000_00, edit("Put by", { kind: "out", toAccountId: null, categoryId: food })],
  ["another account", 3_000_00, edit("Put by", { toAccountId: idOf("Cash") })],
  ["the other way round", 6_000_00, edit("Put by", back)],
  ["a deleted entry", 3_000_00, remove("Put by")],
  ["a payment settled by hand", 1_500_00, settledIn("Pocket money")],
  ["a balance that was read", 4_000_00, (app) => checked(app, 6_000_00)],
  ["an account to spend from", 10_000_00, (app) => typeNow(app, "Savings", "Wallet")],
  ["a closed account that comes back", 2_000_00, remove("In")],
  ["Undo of a new entry", 1_000_00, undoOf(add({}))],
  ["Undo of a change", 2_000_00, undoOf(edit("Put by", { amount: 5_000_00 }))],
  ["Undo of a balance", 5_000_00, undoOf((app) => checked(app, 15_000_00))],
  ["Undo of a type", 300_00, undoOf((app) => typeNow(app, "Cash", "Savings"))],
  ["Undo of a settled payment", 800_00, undoOf(settledIn("Standing order"))],
]

describe.each(moneyWorlds)("goals in %s", (_, open) => {
  let app: MoneyApp
  const begin = async (goals: Start["goals"] = [], more: Partial<Start> = {}) => {
    app = await open({ ...start, goals, ...more })
  }
  const stored = async () => [await app.revision(), await app.rows("goalCorrections")] as const

  describe.each(breaks)("%s", (_name, over, prepare) => {
    it("asks nothing when there is no goal", async () => {
      await begin()
      await (
        await prepare(app)
      )()
      expect(await app.rows("goalCorrections")).toEqual([])
      expect((await said(app)).over).toBe(0)
    })

    it("asks about the only goal, though there is nothing to choose", async () => {
      await begin(openings(10_000_00))
      const send = await prepare(app)
      const before = await said(app)
      const { Bike = 0 } = before.holds
      expect(await asked(send())).toEqual({
        over,
        goals: [{ id: bike, name: "Bike", holds: Bike }],
      })
      expect(await said(app)).toEqual(before)
      await send([{ goalId: bike, amount: over }])
      const after = await said(app)
      expect([after.holds, after.free, after.over]).toEqual([{ Bike: Bike - over }, 0, 0])
    })

    it("asks which of several, stores the answer with it, and one Undo takes back both", async () => {
      await begin(openings(6_000_00, 4_000_00))
      const send = await prepare(app)
      const before = await said(app)
      const { Bike = 0, Trip = 0 } = before.holds
      const question = await asked(send())
      expect(question).toEqual({
        over,
        goals: [
          { id: bike, name: "Bike", holds: Bike },
          { id: trip, name: "Trip", holds: Trip },
        ],
      })
      const [revision] = await stored()
      const wrong: FromGoal[][] = [
        [{ goalId: bike, amount: over + 1 }],
        [{ goalId: savings, amount: over }],
        [{ goalId: bike, amount: over - 1 }],
      ]
      for (const answer of wrong) expect(await asked(send(answer))).toEqual(question)
      expect((await stored())[0]).toBe(revision)

      const fromTrip = Math.min(over, Trip)
      const answer = [
        { goalId: trip, amount: fromTrip },
        ...(over > fromTrip ? [{ goalId: bike, amount: over - fromTrip }] : []),
      ]
      const { changeId } = await send(answer)
      expect((await stored())[0]).toBe(revision + 1)
      const after = await said(app)
      expect(after.holds).toEqual({ Bike: Bike - over + fromTrip, Trip: Trip - fromTrip })
      expect([after.free, after.over]).toEqual([0, 0])
      // Undo itself is not taken back.
      if (changeId === null) return
      await app.undo({ changeId })
      expect(await said(app)).toEqual(before)
    })
  })

  it("asks when an entry is given to a goal and the others hold all there is", async () => {
    await begin(openings(6_000_00, 4_000_00))
    const send = await edit("Put by", { goalId: bike })(app)
    expect(await asked(send())).toMatchObject({ over: 3_000_00, goals: [{ holds: 9_000_00 }, {}] })
    await send([{ goalId: trip, amount: 3_000_00 }])
    expect((await said(app)).holds).toEqual({ Bike: 9_000_00, Trip: 1_000_00 })
  })

  it("says nothing of a goal that a change of kind leaves alone", async () => {
    await begin(openings(5_000_00))
    await (
      await add({ ...back, amount: 2_000_00 })(app)
    )()
    expect(await said(app)).toMatchObject({ holds: { Bike: 5_000_00 }, free: 3_000_00 })
  })

  it("count what is moved for a goal, taken back, and paid straight from it", async () => {
    await begin(openings(1_000_00))
    await app.saveEntry(newEntry({ goalId: bike, amount: 4_000_00 }))
    expect((await holds(app)).Bike).toBe(5_000_00)
    await app.saveEntry(newEntry({ ...back, goalId: bike, amount: 500_00 }))
    const paid = { kind: "out", accountId: savings, toAccountId: null, categoryId: food } as const
    await app.saveEntry(newEntry({ ...paid, goalId: bike, amount: 1_500_00 }))
    expect(await said(app)).toMatchObject({ holds: { Bike: 3_000_00 }, total: 12_000_00 })
  })

  it("are emptied, and never hold less than nothing", async () => {
    await begin(openings(1_000_00, 2_000_00))
    const { changeId, emptied } = await app.saveEntry(
      newEntry({ ...back, goalId: bike, amount: 1_100_00 }),
    )
    expect(emptied).toEqual(["Bike"])
    expect((await said(app)).holds).toEqual({ Bike: 0, Trip: 2_000_00 })
    expect(await app.rows("goalCorrections")).toEqual([])
    await app.undo({ changeId })
    expect((await said(app)).holds).toEqual({ Bike: 1_000_00, Trip: 2_000_00 })
  })

  it("tell which check a correction belongs to", async () => {
    await begin(openings(10_000_00))
    await (
      await checked(app, 9_000_00)
    )([{ goalId: bike, amount: 1_000_00 }])
    const last = (await app.rows("balanceChecks")).find(({ amount }) => amount === 9_000_00)
    expect(await app.rows("goalCorrections")).toMatchObject([
      { goalId: bike, amount: -1_000_00, balanceCheckId: last?.id, keeps: false },
    ])
  })

  it("lose an entry that has nothing to do with savings any more", async () => {
    await begin(openings(1_000_00))
    const input = newEntry({ goalId: bike })
    await app.saveEntry(input)
    await app.saveEntry({ ...input, version: 1, toAccountId: idOf("Cash") })
    const [row] = (await app.rows("transactions")).filter(({ id }) => id === input.id)
    expect(row).toMatchObject({ toAccountId: idOf("Cash"), goalId: null })
    expect((await said(app)).holds).toEqual({ Bike: 1_000_00 })
  })

  describe("of an account that is no longer set aside", () => {
    it("hold what they held as long as the rest is enough", async () => {
      const more = [accountRow("Fund", { position: 4, ...aside }), ...(start.accounts ?? [])]
      const reads = [checkRow("Fund", 9_000_00), ...(start.balanceChecks ?? [])]
      const own = [entryRow("For the bike", { ...moved, amount: 2_000_00, goalId: bike })]
      await begin(openings(1_000_00), {
        ...{ accounts: more, balanceChecks: reads },
        transactions: [...(start.transactions ?? []), ...own],
      })
      const before = await said(app)
      expect(before).toMatchObject({ holds: { Bike: 3_000_00 }, total: 21_000_00 })
      const { changeId } = await (await typeNow(app, "Savings", "Wallet"))()
      expect(await said(app)).toMatchObject({ holds: { Bike: 3_000_00 }, total: 9_000_00 })
      expect(await app.rows("goalCorrections")).toMatchObject([{ amount: 2_000_00, keeps: true }])
      await app.undo({ changeId })
      expect(await said(app)).toEqual(before)
    })
  })

  describe("that are new, changed or ended", () => {
    it("start with a part of what is free, and with no more", async () => {
      await begin(openings(6_000_00))
      const { free } = await said(app)
      expect(free).toBe(4_000_00)
      const refused = app.saveGoal(newGoal("Trip", { opening: 4_000_01 }))
      await expect(refused).rejects.toMatchObject({ code: "rule", detail: { free: "400000" } })
      await app.saveGoal(newGoal("Trip", { opening: 4_000_00 }))
      expect(await said(app)).toMatchObject({ holds: { Bike: 6_000_00, Trip: 4_000_00 }, free: 0 })
    })

    it("are stored once when the same request comes twice", async () => {
      await begin()
      const input = newGoal("Trip", { opening: 4_000_00 })
      const first = await app.saveGoal(input)
      expect(await app.saveGoal(input)).toEqual({ changeId: null })
      expect((await holds(app)).Trip).toBe(4_000_00)
      await app.undo(first)
      expect(await holds(app)).toEqual({})
    })

    it("have names of their own among the open ones", async () => {
      await begin(openings(1_000_00))
      expect(await refusal(app.saveGoal({ ...newGoal("bike"), id: trip }))).toMatch(/that name/)
      await app.saveEntry(newEntry({ goalId: bike }))
      const [goal] = (await app.lists()).goals
      await app.endGoal({ id: bike, version: goal?.version ?? 0 })
      expect(await refusal(app.saveGoal({ ...newGoal("bike"), id: trip }))).toBe("stored")
      const [ended] = (await app.lists()).goals.filter(({ ended }) => ended)
      expect(await refusal(app.reopenGoal({ id: bike, version: ended?.version ?? 0 }))).toMatch(
        /Rename that one first/,
      )
    })

    it("are deleted when nothing points to them, and otherwise ended", async () => {
      await begin(openings(1_000_00, 2_000_00))
      await app.saveEntry(newEntry({ goalId: bike }))
      const seen = async (id: string) => {
        const goal = (await app.lists()).goals.find((one) => one.id === id)
        return { id, version: goal?.version ?? 0 }
      }
      expect(await app.endGoal(await seen(trip))).toMatchObject({ deleted: true })
      const { changeId } = await app.endGoal(await seen(bike))
      expect(await said(app)).toMatchObject({ holds: { Bike: 0 }, free: 11_000_00 })
      await app.undo({ changeId })
      expect(await said(app)).toMatchObject({ holds: { Bike: 2_000_00 }, free: 9_000_00 })
    })

    it("say how much is free once one ends: what it holds by then, and is there", async () => {
      const checks = (amount: number) => ({
        balanceChecks: [
          ...[checkRow("Main bank", 60_000_00), checkRow("Savings", amount)],
          ...[checkRow("Deposit", 0), checkRow("Cash", 300_00)],
        ],
      })
      await begin(openings(6_000_00, 4_000_00), checks(7_000_00))
      expect(await app.endGoal({ id: bike, version: 1 })).toMatchObject({ freed: 6_000_00 })
      await begin(openings(6_000_00, 4_000_00), checks(6_000_00))
      expect(await app.endGoal({ id: trip, version: 1 })).toMatchObject({ freed: 3_000_00 })
    })

    it("ask when an ended one opens again and its money is in another", async () => {
      await begin(openings(6_000_00, 4_000_00))
      await app.saveEntry(newEntry({ goalId: trip }))
      const { changeId } = await app.endGoal({ id: trip, version: 1 })
      await fill(app)
      const [, ended] = (await app.lists()).goals
      const reopen = (fromGoals?: FromGoal[]) =>
        app.reopenGoal({ id: trip, version: ended?.version ?? 0, fromGoals })
      const question = {
        over: 5_000_00,
        goals: [
          { id: bike, name: "Bike", holds: 11_000_00 },
          { id: trip, name: "Trip", holds: 5_000_00 },
        ],
      }
      expect(await asked(reopen())).toEqual(question)
      expect(await asked(app.undo({ changeId }))).toEqual(question)
      await reopen([{ goalId: bike, amount: 5_000_00 }])
      expect((await said(app)).holds).toEqual({ Bike: 6_000_00, Trip: 5_000_00 })
    })
  })

  describe("what repeats for a goal", () => {
    const plan = (change: object = {}) =>
      itemRow("To the bike", {
        ...{ entryKind: "move", label: "move", ...moved, amount: 1_000_00, goalId: bike },
        ...{ rule: { repeats: "month", every: 1, day: 24 }, startsOn: "2026-12-24", ...change },
      })
    const pay = (change: Partial<EntryInput>) => {
      const about = { itemId: idOf("To the bike"), date: "2026-12-24", result: "paid" } as const
      return app.settle({ ...about, entry: newEntry({ goalId: undefined, ...change }) })
    }
    const goalOfIt = async () =>
      (await app.rows("transactions")).find(({ itemId }) => itemId !== null)?.goalId

    it("gives its goal to an entry that says nothing of one", async () => {
      await begin(openings(5_000_00, 4_000_00), { items: [plan()] })
      await pay({})
      expect(await goalOfIt()).toBe(bike)
      expect((await said(app)).holds).toEqual({ Bike: 6_000_00, Trip: 4_000_00 })
    })

    it.each([null, trip])("lets somebody say another, or none: %s", async (goalId) => {
      await begin(openings(5_000_00, 4_000_00), { items: [plan()] })
      await pay({ goalId })
      expect(await goalOfIt()).toBe(goalId)
    })

    it("does so for one that has ended since, which nothing else can have", async () => {
      const goals = [goalRow("Bike", { status: "ended" }), goalRow("Trip", { position: 1 })]
      await begin(goals, { items: [plan()] })
      expect(await refusal(app.saveEntry(newEntry({ goalId: bike, amount: 10_00 })))).toBe(
        "Bike has ended. Pick another goal.",
      )
      await pay({ goalId: bike })
      expect(await goalOfIt()).toBe(bike)
      expect((await said(app)).holds).toMatchObject({ Trip: 0 })
    })

    it("gives none to an entry between accounts that hold nothing set aside", async () => {
      await begin(openings(5_000_00), {
        items: [plan({ entryKind: "out", label: "bill", toAccountId: null, categoryId: food })],
      })
      await pay({ kind: "out", toAccountId: null, categoryId: food })
      expect(await goalOfIt()).toBeNull()
    })
  })

  describe("on two devices", () => {
    it("cannot both have the last of the savings", async () => {
      await begin(openings(5_000_00, 4_000_00))
      const give = (goalId: string, was: number) =>
        app.correctGoals({ goals: [{ id: newId(), goalId, was, now: was + 1_000_00 }] })
      const both = await Promise.allSettled([give(bike, 5_000_00), give(trip, 4_000_00)])
      const refused = both.filter(({ status }) => status === "rejected")
      expect(refused).toMatchObject([{ reason: { code: "busy" } }])
      // The browser sends that one again.
      const last = both[0].status === "rejected" ? give(bike, 5_000_00) : give(trip, 4_000_00)
      await expect(last).rejects.toMatchObject({ code: "rule", detail: { free: "0" } })
      expect(await said(app)).toMatchObject({ total: 10_000_00, free: 0, over: 0 })
    })

    it("take out what is missing once, though each says another goal", async () => {
      await begin(openings(6_000_00, 4_000_00), {
        balanceChecks: [
          checkRow("Main bank", 60_000_00),
          checkRow("Savings", 6_000_00),
          checkRow("Deposit", 0),
          checkRow("Cash", 300_00),
        ],
      })
      const take = (goalId: string, was: number, over = 1_000_00) =>
        app.correctGoals({ over, goals: [{ id: newId(), goalId, was, now: was - over }] })
      expect((await said(app)).over).toBe(1_000_00)
      const old = "What your goals hold has changed. Look at it again."
      expect(await refusal(take(bike, 6_000_00, 900_00))).toBe(old)
      await take(bike, 6_000_00)
      // The answer to the first got lost, so it comes again.
      expect(await take(bike, 6_000_00)).toEqual({ changeId: null, over: 0 })
      expect(await refusal(take(trip, 4_000_00))).toBe(old)
      expect(await said(app)).toMatchObject({ holds: { Bike: 5_000_00, Trip: 4_000_00 }, free: 0 })
    })

    it("take out exactly what is missing, and move nothing between them with it", async () => {
      await begin(openings(6_000_00, 4_000_00), {
        balanceChecks: [
          checkRow("Main bank", 60_000_00),
          checkRow("Savings", 6_000_00),
          checkRow("Deposit", 0),
          checkRow("Cash", 300_00),
        ],
      })
      const say = (...now: number[]) =>
        app.correctGoals({
          over: 1_000_00,
          goals: [
            { id: newId(), goalId: bike, was: 6_000_00, now: now[0] ?? 0 },
            { id: newId(), goalId: trip, was: 4_000_00, now: now[1] ?? 0 },
          ],
        })
      const exactly = "Say where all of it came from, and no more than that."
      expect(await refusal(say(4_000_00, 4_000_00))).toBe(exactly)
      expect(await refusal(say(5_500_00, 4_000_00))).toBe(exactly)
      expect(await refusal(say(4_000_00, 5_000_00))).toBe(exactly)
      expect((await said(app)).over).toBe(1_000_00)
      await say(5_400_00, 3_600_00)
      expect(await said(app)).toMatchObject({ holds: { Bike: 5_400_00, Trip: 3_600_00 }, over: 0 })
    })

    it("say how much is still missing after a part of it, and what an entry does for its goal", async () => {
      await begin(openings(6_000_00, 4_000_00), {
        balanceChecks: [
          checkRow("Main bank", 60_000_00),
          checkRow("Savings", 6_000_00),
          checkRow("Deposit", 0),
          checkRow("Cash", 300_00),
          checkRow("Fund", 0),
        ],
        accounts: [...(start.accounts ?? []), accountRow("Fund", { position: 4, ...aside })],
      })
      const lower = (was: number, now: number) =>
        app.correctGoals({ goals: [{ id: newId(), goalId: bike, was, now }] })
      expect(await lower(6_000_00, 5_600_00)).toMatchObject({ over: 600_00 })
      expect(await lower(6_000_00, 5_600_00)).toEqual({ changeId: null, over: 600_00 })
      expect(await lower(5_600_00, 4_000_00)).toMatchObject({ over: 0 })
      expect(await lower(4_000_00, 4_500_00)).toMatchObject({ over: 0 })

      const towards = newEntry({ goalId: bike })
      expect(await app.saveEntry(towards)).toMatchObject({ forGoal: 1_000_00 })
      expect(await app.saveEntry(towards)).toMatchObject({ changeId: null, forGoal: 1_000_00 })
      const toCash = newEntry({ goalId: bike, toAccountId: idOf("Cash") })
      expect(await app.saveEntry(toCash)).toMatchObject({ forGoal: 0 })
      const within = newEntry({ goalId: bike, accountId: savings, toAccountId: idOf("Fund") })
      expect(await app.saveEntry(within)).toMatchObject({ forGoal: 0 })
      const taken = newEntry({ ...back, goalId: bike, amount: 200_00 })
      expect(await app.saveEntry(taken)).toMatchObject({ forGoal: -200_00 })
    })

    it("ask the second one that puts the same entry into another goal", async () => {
      await begin(openings(5_000_00, 4_000_00))
      const inputs = [bike, trip].map((goalId) =>
        newEntry({ kind: "in", accountId: savings, toAccountId: null, categoryId: salary, goalId }),
      )
      const [first, second] = inputs.map((input) => () => app.saveEntry(input))
      await first?.()
      // What came in is there as well, so nothing is missing.
      await second?.()
      expect(await said(app)).toMatchObject({ holds: { Bike: 6_000_00, Trip: 5_000_00 }, over: 0 })
    })

    it("store the same change once", async () => {
      await begin(openings(5_000_00))
      const goals = [{ id: newId(), goalId: bike, was: 5_000_00, now: 6_000_00 }]
      expect((await app.correctGoals({ goals })).changeId).not.toBeNull()
      expect(await app.correctGoals({ goals })).toEqual({ changeId: null, over: 0 })
      const old = app.correctGoals({
        goals: [{ id: newId(), goalId: bike, was: 5_000_00, now: 7_000_00 }],
      })
      await expect(old).rejects.toMatchObject({ code: "conflict" })
      expect((await said(app)).holds).toEqual({ Bike: 6_000_00 })
    })
  })

  describe("while nobody is there", () => {
    const due = (name: string, change: object) =>
      itemRow(name, {
        ...{ accountId: savings, categoryId: food, startsOn: "2026-12-24", amount: 4_000_00 },
        ...{ rule: { repeats: "month", every: 1, day: 24 }, ...change },
      })

    it("the job stores what is true, chooses no goal, and the lists say how much is missing", async () => {
      await begin(openings(6_000_00, 4_000_00), { items: [due("Rent", {})] })
      await runJob(app)
      expect(await said(app)).toEqual({
        ...{ holds: { Bike: 6_000_00, Trip: 4_000_00 }, total: 6_000_00, free: 0, over: 4_000_00 },
      })
      expect(await app.rows("goalCorrections")).toEqual([])
    })

    it("the job empties the goal that it was taken from, and says nothing else", async () => {
      await begin(openings(1_000_00, 4_000_00), { items: [due("Rent", { goalId: bike })] })
      await runJob(app)
      expect(await said(app)).toMatchObject({ holds: { Bike: 0, Trip: 4_000_00 }, over: 0 })
      expect(await shortOf(app)).toEqual({ Bike: 3_000_00, Trip: 0 })
      expect(await app.rows("goalCorrections")).toEqual([])
      const [entry] = (await app.rows("transactions")).filter(({ itemId }) => itemId !== null)
      expect(entry).toMatchObject({ goalId: bike, assumed: true })
    })

    describe("a payment that took more than its goal held", () => {
      const settledRent = async () => {
        await begin(openings(1_000_00, 4_000_00), { items: [due("Rent", { goalId: bike })] })
        await runJob(app)
        const [entry] = (await app.rows("transactions")).filter(({ itemId }) => itemId !== null)
        if (entry === undefined) throw new Error("the job took nothing")
        return entry
      }
      const removed = ({ id, version }: { id: string; version: number }) =>
        app.removeEntry({ id, version, bill: "skipped" })

      it("gives back only what the goal had, once it is deleted", async () => {
        const { changeId } = await removed(await settledRent())
        expect(await said(app)).toMatchObject({ holds: { Bike: 1_000_00, Trip: 4_000_00 } })
        await app.undo({ changeId })
        expect(await said(app)).toMatchObject({ holds: { Bike: 0, Trip: 4_000_00 } })
      })

      it("takes less from what the goal had, once it is smaller", async () => {
        const row = await settledRent()
        const { id, version, kind, accountId, toAccountId, categoryId, date, note, goalId } = row
        const input = { id, version, kind, accountId, toAccountId, categoryId, date, note, goalId }
        const held = { beforeCheck: false, toBeforeCheck: false, bill: "skipped" as const }
        await app.saveEntry({ ...input, ...held, amount: 3_500_00 })
        expect((await said(app)).holds).toMatchObject({ Bike: 0 })
        const [again] = (await app.rows("transactions")).filter((one) => one.id === id)
        await app.saveEntry({ ...input, ...held, version: again?.version ?? 0, amount: 600_00 })
        expect((await said(app)).holds).toMatchObject({ Bike: 400_00 })
        // On another day it is the same payment, also once it is gone.
        const [then] = (await app.rows("transactions")).filter((one) => one.id === id)
        const later = { ...input, ...held, version: then?.version ?? 0, amount: 4_000_00 }
        await app.saveEntry({ ...later, date: today })
        const [last] = (await app.rows("transactions")).filter((one) => one.id === id)
        if (last === undefined) throw new Error("the entry is gone")
        await removed(last)
        expect((await said(app)).holds).toMatchObject({ Bike: 1_000_00 })
      })

      it("is covered by what is put by next, and leaves that to the goal once it is gone", async () => {
        const row = await settledRent()
        app.clock.now += 60_000
        await app.saveEntry(newEntry({ amount: 500_00, goalId: bike }))
        expect((await said(app)).holds).toMatchObject({ Bike: 0 })
        expect(await shortOf(app)).toMatchObject({ Bike: 2_500_00 })
        await removed(row)
        expect((await said(app)).holds).toMatchObject({ Bike: 1_500_00 })
      })

      it("is paid by one that is deleted, when it came after that one", async () => {
        await begin(openings(1_000_00, 4_000_00), {})
        const first = newEntry({ ...back, amount: 800_00, goalId: bike })
        await app.saveEntry(first)
        app.clock.now += 60_000
        await app.saveEntry(newEntry({ ...back, amount: 500_00, goalId: bike }))
        expect((await said(app)).holds).toMatchObject({ Bike: 0 })
        await removed({ id: first.id, version: 1 })
        expect((await said(app)).holds).toMatchObject({ Bike: 500_00 })
      })
    })

    describe("a goal that more was taken out of than was put by", () => {
      const once = { rule: { repeats: "once" } } as const
      const spend = (amount: number, change: Partial<EntryInput> = {}) =>
        newEntry({ ...back, goalId: bike, amount, ...change })
      const later = <T>(does: () => Promise<T>) => {
        app.clock.now += 60_000
        return does()
      }
      const version = async (id: string) =>
        (await app.rows("transactions")).find((row) => row.id === id)?.version ?? 0
      const bikeNow = async () => {
        await said(app)
        const { holds: own = 0, short = 0 } = (await app.lists()).goals[0] ?? {}
        return own - short
      }

      it.each([true, false])("counts what happened, in any order; the job ran: %s", async (ran) => {
        const items = ["2026-12-22", "2026-12-23", "2026-12-24"].map((startsOn, index) =>
          due(`Part ${String(index)}`, { ...once, startsOn, goalId: bike, amount: 1_000_00 }),
        )
        await begin(openings(1_000_00), { items })
        if (ran) await runJob(app)
        const about = { accountId: savings, amount: 9_000_00 }
        const answers = { "Part 0": false, "Part 1": true, "Part 2": false }
        await app.checkBalance(checkFor(await app.snapshot(), about, { answers }))
        expect(await bikeNow()).toBe(0)
      })

      it("holds after Undo what it did, though others came after the entry that changed", async () => {
        await begin(openings(1_000_00), { items: [] })
        const first = spend(1_000_00)
        await app.saveEntry(first)
        await later(() => app.saveEntry(spend(500_00)))
        await later(() => app.saveEntry(newEntry({ goalId: bike, amount: 700_00 })))
        expect(await bikeNow()).toBe(200_00)
        const { changeId } = await later(() =>
          app.saveEntry({ ...first, version: 1, amount: 1_500_00 }),
        )
        expect(await bikeNow()).toBe(-300_00)
        await app.undo({ changeId })
        expect(await bikeNow()).toBe(200_00)
      })

      it("holds the same, whatever day an entry is said to be of", async () => {
        await begin(openings(1_000_00), { items: [] })
        const first = spend(1_000_00, { date: "2026-12-23" })
        await app.saveEntry(first)
        await later(() => app.saveEntry(spend(500_00, { date: "2026-12-24" })))
        const moved = { ...first, date: "2026-12-22" } as const
        await later(() => app.saveEntry({ ...moved, version: 1 }))
        expect(await bikeNow()).toBe(-500_00)
        const less = { ...moved, amount: 200_00 }
        await later(async () => app.saveEntry({ ...less, version: await version(first.id) }))
        expect(await bikeNow()).toBe(300_00)
      })

      it("holds what it did once it is open again, as the payment was not made", async () => {
        await begin(openings(1_000_00), { items: [due("Rent", { ...once, goalId: bike })] })
        const seen = async () => ({ id: bike, version: (await app.lists()).goals[0]?.version ?? 0 })
        await app.endGoal(await seen())
        await runJob(app)
        expect(await app.reopenGoal(await seen())).toMatchObject({ emptied: ["Bike"] })
        expect(await bikeNow()).toBe(-3_000_00)
        const about = { accountId: savings, amount: 10_000_00 }
        const answers = { Rent: false }
        await app.checkBalance(checkFor(await app.snapshot(), about, { answers }))
        expect(await bikeNow()).toBe(1_000_00)
      })

      it.each([
        ["less", 600_00, 1_400_00],
        ["the same", 4_000_00, -2_000_00],
      ])(
        "holds what is right once %s was really paid, and after Undo",
        async (_what, amount, then) => {
          await begin(openings(1_000_00), { items: [due("Rent", { ...once, goalId: bike })] })
          await runJob(app)
          await later(() => app.saveEntry(newEntry({ goalId: bike })))
          expect(await bikeNow()).toBe(-2_000_00)
          const paid = {
            kind: "out",
            accountId: savings,
            toAccountId: null,
            categoryId: food,
          } as const
          const entry = newEntry({ ...paid, amount, goalId: bike, date: "2026-12-24" })
          const about = { itemId: idOf("Rent"), date: "2026-12-24", result: "paid", entry } as const
          const { changeId } = await later(() => app.settle(about))
          expect(await bikeNow()).toBe(then)
          await app.undo({ changeId })
          expect(await bikeNow()).toBe(-2_000_00)
        },
      )

      it("is named when a change makes it short or shorter, and by no other change", async () => {
        await begin(openings(1_000_00, 2_000_00), { items: [] })
        const named = async (input: EntryInput) => (await app.saveEntry(input)).emptied
        expect(await named(spend(1_000_00))).toEqual([])
        const more = spend(500_00)
        expect(await named(more)).toEqual(["Bike"])
        expect(await named(spend(100_00))).toEqual(["Bike"])
        expect(await named(spend(100_00, { goalId: trip }))).toEqual([])
        expect(await named(newEntry({ goalId: bike, amount: 200_00 }))).toEqual([])
        expect(await named({ ...more, version: 1, amount: 400_00 })).toEqual([])
        expect(await bikeNow()).toBe(-300_00)
      })

      it("stays as short as it was when an account becomes something else", async () => {
        await begin(openings(1_000_00), {
          items: [],
          accounts: [...(start.accounts ?? []), accountRow("Fund", { position: 4, ...aside })],
          balanceChecks: [...(start.balanceChecks ?? []), checkRow("Fund", 9_000_00)],
        })
        await app.saveEntry(spend(1_500_00))
        const { changeId } = await (await typeNow(app, "Savings", "Wallet"))()
        expect(await bikeNow()).toBe(-500_00)
        await app.undo({ changeId })
        expect(await bikeNow()).toBe(-500_00)
      })

      describe("and of which somebody says what it holds", () => {
        const say = (now: number, { id = newId(), was = -500_00 } = {}) =>
          app.correctGoals({ goals: [{ id, goalId: bike, was, now }] })
        const beShort = async () => {
          await begin(openings(1_000_00), { items: [] })
          await app.saveEntry(spend(1_500_00))
          expect(await said(app)).toMatchObject({ holds: { Bike: 0 }, free: 8_500_00 })
        }

        it("holds that, and takes no more than that from what is free", async () => {
          await beShort()
          const refused = say(8_500_01)
          await expect(refused).rejects.toMatchObject({ code: "rule", detail: { free: "850000" } })
          const { changeId } = await say(300_00)
          expect(await said(app)).toMatchObject({ holds: { Bike: 300_00 }, free: 8_200_00 })
          expect(await shortOf(app)).toEqual({ Bike: 0 })
          // The same request again, and what is put by from here on counts whole.
          expect(await say(300_00)).toEqual({ changeId: null, over: 0 })
          await later(() => app.saveEntry(newEntry({ goalId: bike })))
          expect(await bikeNow()).toBe(1_300_00)
          await app.undo({ changeId: changeId ?? "" })
          expect(await bikeNow()).toBe(500_00)
        })

        it("starts again from nothing", async () => {
          await beShort()
          const { changeId } = await say(0)
          expect(changeId).not.toBeNull()
          expect(await bikeNow()).toBe(0)
          expect((await said(app)).free).toBe(8_500_00)
          expect(await say(0)).toEqual({ changeId: null, over: 0 })
          await later(() => app.saveEntry(newEntry({ goalId: bike })))
          expect(await bikeNow()).toBe(1_000_00)
        })

        it("is looked at again when it became shorter on another device meanwhile", async () => {
          await beShort()
          await app.saveEntry(spend(400_00))
          await expect(say(300_00)).rejects.toMatchObject({ code: "conflict" })
          await say(300_00, { was: -900_00 })
          expect(await bikeNow()).toBe(300_00)
        })

        it.for([250_00, 500_00])(
          "starts again once, though its answer was lost and %d paise went since",
          async (since) => {
            await beShort()
            const id = newId()
            await say(0, { id })
            await later(() => app.saveEntry(spend(since)))
            // The very same again. After ₹500 the goal is as short as it was seen then.
            await expect(say(0, { id })).rejects.toMatchObject({ code: "conflict" })
            expect(await bikeNow()).toBe(-since)
            await later(() => app.saveEntry(newEntry({ goalId: bike })))
            expect(await bikeNow()).toBe(1_000_00 - since)
          },
        )
      })
    })

    it("holds up nothing that makes it no worse, and asks about all of it where it does", async () => {
      await begin(openings(6_000_00, 4_000_00), { items: [due("Rent", {})] })
      await runJob(app)
      await app.saveEntry(newEntry({ amount: 1_000_00 }))
      expect((await said(app)).over).toBe(3_000_00)
      expect(await asked((await add({ ...back, amount: 500_00 })(app))())).toMatchObject({
        over: 3_500_00,
      })
      const goals = [
        { id: newId(), goalId: bike, was: 6_000_00, now: 5_000_00 },
        { id: newId(), goalId: trip, was: 4_000_00, now: 2_000_00 },
      ]
      await app.correctGoals({ goals })
      expect(await said(app)).toMatchObject({ holds: { Bike: 5_000_00, Trip: 2_000_00 }, over: 0 })
    })
  })
})
