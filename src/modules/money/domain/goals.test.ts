import { describe, expect, it } from "vitest"
import { newId } from "@/shared/id"
import { goalProblems, questionAsked, questionIn } from "./goal-input"
import {
  answers,
  type Goal,
  type GoalFacts,
  heldIn,
  inOneYear,
  keepGoals,
  leftToSave,
  monthsToGoal,
  setAsideFor,
} from "./goals"

const bike: Goal = {
  ...{ id: "bike", name: "Bike", target: 1_00_000_00, monthly: 4_000_00 },
  ...{ opening: 5_000_00, status: "active" },
}
const trip: Goal = { ...bike, id: "trip", name: "Trip", opening: 3_000_00 }
/** ₹10,000 in one account that is set aside. */
const facts = (change: Partial<GoalFacts> = {}): GoalFacts => ({
  ...{ goals: [bike, trip], sums: [], corrected: [] },
  ...{ aside: [{ id: "savings", balance: 10_000_00 }], ...change },
})
const sum = (change: object) => ({
  ...{ goalId: "bike", kind: "move" as const, accountId: "bank", toAccountId: "savings" },
  ...{ amount: 1_000_00, ...change },
})
const taken = sum({ accountId: "savings", toAccountId: "bank" })
const nothing = { kept: [], from: undefined }

describe("what a goal holds", () => {
  it("is its opening, its entries and its corrections", () => {
    const sums = [sum({ amount: 4_000_00 }), taken, sum({ goalId: "trip", amount: 9_00 })]
    const corrected = [{ goalId: "bike", amount: -500_00 }]
    expect(heldIn(bike, facts({ sums, corrected }))).toEqual({ holds: 7_500_00, short: 0 })
  })

  it.each([
    ["paid straight from savings", { kind: "out", accountId: "savings", toAccountId: null }, -1],
    ["interest", { kind: "in", accountId: "savings", toAccountId: null }, 1],
    ["between two accounts that are set aside", { accountId: "deposit" }, 0],
    ["between two that are not", { toAccountId: "cash" }, 0],
  ])("counts an entry %s as the accounts do", (_, change, times) => {
    const aside = ["savings", "deposit"].map((id) => ({ id, balance: 5_000_00 }))
    const { holds } = heldIn(bike, facts({ sums: [sum(change)], aside }))
    expect(holds).toBe(5_000_00 + times * 1_000_00)
  })

  it("is never less than nothing, and says how much more was taken out", () => {
    const sums = [{ ...taken, amount: 6_000_00 }]
    expect(heldIn(bike, facts({ sums }))).toEqual({ holds: 0, short: 1_000_00 })
    const covered = [...sums, sum({ amount: 1_200_00 })]
    expect(heldIn(bike, facts({ sums: covered }))).toEqual({ holds: 200_00, short: 0 })
  })

  it("is nothing once it has ended, and it is short of nothing", () => {
    const ended: Goal = { ...bike, status: "ended" }
    expect(heldIn(ended, facts())).toEqual({ holds: 0, short: 0 })
    const sums = [{ ...taken, amount: 6_000_00 }]
    expect(heldIn(ended, facts({ sums }))).toEqual({ holds: 0, short: 0 })
  })
})

describe("what is set aside", () => {
  it("is free where it is in no goal", () => {
    expect(setAsideFor(facts())).toEqual({ total: 10_000_00, free: 2_000_00, over: 0 })
  })

  it("says what the goals hold too much", () => {
    const aside = [{ id: "savings", balance: 7_000_00 }]
    expect(setAsideFor(facts({ aside }))).toEqual({ total: 7_000_00, free: 0, over: 1_000_00 })
  })

  it("is nothing when the accounts are below zero together", () => {
    const aside = [
      { id: "savings", balance: 1_000_00 },
      { id: "deposit", balance: -2_000_00 },
    ]
    expect(setAsideFor(facts({ aside }))).toEqual({ total: 0, free: 0, over: 8_000_00 })
  })
})

describe("an answer", () => {
  const question = {
    over: 3_000_00,
    goals: [
      { id: "bike", name: "Bike", holds: 5_000_00 },
      { id: "trip", name: "Trip", holds: 2_000_00 },
    ],
  }
  it.each([
    ["all from one", [["bike", 3_000_00]], true],
    ["some from each", [["bike", 1_000_00], ["trip", 2_000_00]], true], // prettier-ignore
    ["too little", [["bike", 2_999_99]], false],
    ["too much", [["bike", 3_000_01]], false],
    ["more than one holds", [["trip", 3_000_00]], false],
    ["one goal twice", [["bike", 1_000_00], ["bike", 2_000_00]], false], // prettier-ignore
    ["a goal that is not asked about", [["car", 3_000_00]], false],
    ["less than nothing", [["bike", 4_000_00], ["trip", -1_000_00]], false], // prettier-ignore
    ["nothing", [], false],
  ] as [string, [string, number][], boolean][])("with %s", (_, from, is) => {
    const given = from.map(([goalId, amount]) => ({ goalId, amount }))
    expect(answers(question, given)).toBe(is)
  })

  it("is asked for in words that go through a request and back", () => {
    const goals = question.goals.map((goal) => ({ ...goal, id: newId() }))
    expect(questionIn(questionAsked({ ...question, goals }))).toEqual({ ...question, goals })
  })
})

describe("a change", () => {
  const less = facts({ aside: [{ id: "savings", balance: 7_000_00 }] })

  it("that leaves enough needs nothing", () => {
    const enough = facts({ aside: [{ id: "savings", balance: 8_000_00 }] })
    expect(keepGoals(facts(), enough, nothing)).toEqual({ steps: [], emptied: [], asks: null })
  })

  it("that leaves too little asks, and is stored with a right answer", () => {
    const { asks, steps } = keepGoals(facts(), less, nothing)
    expect(asks).toMatchObject({ over: 1_000_00, goals: [{ id: "bike" }, { id: "trip" }] })
    expect(steps).toEqual([])
    const from = [{ goalId: "trip", amount: 1_000_00 }]
    expect(keepGoals(facts(), less, { kept: [], from })).toEqual({
      steps: [{ goalId: "trip", amount: -1_000_00, keeps: false }],
      ...{ emptied: [], asks: null },
    })
    const wrong = [{ goalId: "trip", amount: 9_00 }]
    expect(keepGoals(facts(), less, { kept: [], from: wrong })).toMatchObject({ asks, steps: [] })
  })

  it("does not ask about goals that hold nothing", () => {
    const goals = [
      { ...bike, opening: 8_000_00 },
      { ...trip, opening: 0 },
    ]
    const { asks } = keepGoals(facts({ goals }), { ...less, goals }, nothing)
    expect(asks?.goals.map(({ id }) => id)).toEqual(["bike"])
  })

  it("goes through when it was too much before and is no worse", () => {
    expect(keepGoals(less, less, nothing).asks).toBeNull()
    const worse = facts({ aside: [{ id: "savings", balance: 6_000_00 }] })
    expect(keepGoals(less, worse, nothing).asks?.over).toBe(2_000_00)
  })

  describe("that takes more out of a goal than it holds", () => {
    const spent = (amount: number, balance: number) =>
      facts({ sums: [{ ...taken, amount }], aside: [{ id: "savings", balance }] })

    it("stores nothing for it, and names the goal", () => {
      const kept = keepGoals(facts(), spent(6_000_00, 4_000_00), nothing)
      expect(kept).toEqual({ steps: [], emptied: ["Bike"], asks: null })
    })

    it("asks only about the others, and their answer covers nothing of it", () => {
      const after = spent(6_000_00, 2_500_00)
      const { asks } = keepGoals(facts(), after, nothing)
      expect(asks).toEqual({ over: 500_00, goals: [{ id: "trip", name: "Trip", holds: 3_000_00 }] })
      const from = [{ goalId: "trip", amount: 500_00 }]
      expect(keepGoals(facts(), after, { kept: [], from }).steps).toEqual([
        { goalId: "trip", amount: -500_00, keeps: false },
      ])
    })

    it("names it again only when it is shorter than before", () => {
      const before = spent(6_000_00, 4_000_00)
      const emptied = (after: GoalFacts) => keepGoals(before, after, nothing).emptied
      expect(emptied(spent(6_100_00, 3_900_00))).toEqual(["Bike"])
      expect(emptied(before)).toEqual([])
      expect(emptied(spent(5_500_00, 4_500_00))).toEqual([])
    })
  })

  it("of what an account is for leaves in each goal what it held", () => {
    const sums = [sum({ amount: 2_000_00 })]
    const both = [
      { id: "savings", balance: 4_000_00 },
      { id: "deposit", balance: 20_000_00 },
    ]
    const before = facts({ sums, aside: both })
    const after = facts({ sums, aside: both.slice(1) })
    const { steps, asks } = keepGoals(before, after, nothing)
    expect(steps).toEqual([{ goalId: "bike", amount: 2_000_00, keeps: true }])
    expect(asks).toBeNull()
    // Undo takes the correction back, and the entries mean again what they did.
    const corrected = [{ goalId: "bike", amount: 2_000_00 }]
    const kept = [{ goalId: "bike", amount: -2_000_00 }]
    const back = keepGoals({ ...after, corrected }, before, { kept, from: undefined })
    expect(back.steps).toEqual([])
  })

  it("leaves a goal that has ended out of the question, and keeps its past", () => {
    const goals = [bike, { ...trip, status: "ended" as const }]
    const sums = [sum({ goalId: "trip" })]
    const before = facts({ goals, sums })
    const after = facts({ goals, sums, aside: [{ id: "deposit", balance: 4_000_00 }] })
    expect(keepGoals(before, after, nothing)).toEqual({
      steps: [{ goalId: "trip", amount: 1_000_00, keeps: true }],
      emptied: [],
      asks: { over: 1_000_00, goals: [{ id: "bike", name: "Bike", holds: 5_000_00 }] },
    })
  })
})

describe("the time that a goal takes", () => {
  it.each([
    [38_000_00, 16],
    [99_999_99, 1],
    [1_00_000_00, 0],
    [1_20_000_00, 0],
  ])("is counted in whole months from %i on", (holds, months) => {
    expect(monthsToGoal({ ...bike, holds, short: 0 })).toBe(months)
  })

  it("is not known when nobody said how much a month", () => {
    expect(monthsToGoal({ ...bike, monthly: null, holds: 0, short: 0 })).toBeNull()
  })

  it("covers first what the goal is short of", () => {
    const short = { ...bike, holds: 0, short: 2_000_00 }
    expect(leftToSave(short)).toBe(1_02_000_00)
    expect([25, 26]).toEqual([monthsToGoal({ ...short, short: 0 }), monthsToGoal(short)])
  })

  it("is a year with an amount in whole hundreds", () => {
    expect([1_00_000_00, 12_000_00, 1_00].map(inOneYear)).toEqual([8_400_00, 1_000_00, 100_00])
  })
})

describe("the form of a goal", () => {
  const listed = {
    ...{ id: "bike", name: "Bike", target: 1_00, monthly: null, version: 1 },
    ...{ holds: 0, short: 0, ended: false, used: false },
  }
  const lists = { goals: [listed], setAside: { total: 9_00, free: 5_00, over: 0 } }
  const input = { id: "new", version: 0, name: "Trip", target: 1_00, monthly: null }

  it.each([
    ["nothing", {}, []],
    ["a name that another one has", { name: " bIKE " }, ["name"]],
    ["its own name", { id: "bike", version: 1, name: "Bike" }, []],
    ["all that is free", { opening: 5_00 }, []],
    ["more than is free", { opening: 5_01 }, ["opening"]],
  ])("says no to %s", (_, change, fields) => {
    expect(Object.keys(goalProblems({ ...input, ...change }, lists))).toEqual(fields)
  })

  it("lets a new one have the name of one that has ended", () => {
    const ended = { ...lists, goals: [{ ...listed, ended: true }] }
    expect(goalProblems({ ...input, name: "Bike" }, ended)).toEqual({})
  })
})
