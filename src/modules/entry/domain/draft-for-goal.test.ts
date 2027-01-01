import { describe, expect, it } from "vitest"
import type { MoneyLists } from "@/modules/money/domain"
import {
  accountRow,
  cardRow,
  checkRow,
  goalRow,
  idOf,
  itemRow,
  personRow,
  startCategories,
  startTypes,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { type MoneyApp, openMoney } from "../../../../tests/memory/money-app"
import type { Start } from "../../../../tests/memory/world"
import {
  askedOf,
  type Draft,
  type DraftAction,
  draftForGoal,
  draftOf,
  goalsFor,
  keypadOf,
  newDraft,
  readyEntry,
  reduceDraft,
  sendingOf,
  withGoal,
} from "."

const withAmount = { keypad: keypadOf(1_000_00) }

/* An entry that puts something by for a goal, or takes something out. Christmas Day 2026. */

const [bank, card, savings, deposit, ravi, bike, trip] = [
  "Main bank",
  "Everyday card",
  "Savings",
  "Deposit",
  "Ravi",
  "Bike",
  "Trip",
].map(idOf) as [string, string, string, string, string, string, string]

const saving = typeOf("Savings").id
const inside = {
  accountTypes: startTypes,
  accounts: [
    accountRow("Main bank"),
    cardRow("Everyday card", { position: 1 }),
    accountRow("Savings", { position: 2, typeId: saving }),
    accountRow("Deposit", { position: 3, typeId: saving }),
    personRow("Ravi"),
  ],
  balanceChecks: ["Main bank", "Everyday card", "Savings", "Deposit", "Ravi"].map((name) =>
    checkRow(name, 0),
  ),
  categories: startCategories,
  goals: [goalRow("Bike"), goalRow("Trip", { status: "ended", position: 1 })],
  settings: [settingsRow({ payAccountId: card, incomeAccountId: bank })],
} satisfies Start
const app = await openMoney(inside)
const lists: MoneyLists = await app.lists()
const known = async (of: MoneyApp) => ({ lists: await of.lists(), snapshot: await of.snapshot() })

const start = (mode: Draft["mode"]) =>
  newDraft({ id: idOf("new"), mode, today: "2026-12-25" }, lists)
const after = (draft: Draft, ...actions: DraftAction[]) =>
  actions.reduce((now, action) => reduceDraft(now, action, lists), draft)
const from = (accountId: string): DraftAction => ({ do: "account", accountId })
const to = (accountId: string): DraftAction => ({ do: "to", accountId })
const forBike: DraftAction = { do: "goal", goalId: bike }
const names = (draft: Draft) => goalsFor(draft, lists).map(({ name }) => name)

describe("the goals to choose from", () => {
  it.each([
    ["into the savings", start("move"), [from(bank), to(savings)], ["Bike"]],
    ["out of the savings", start("move"), [from(savings), to(bank)], ["Bike"]],
    ["spent from the savings", start("out"), [from(savings)], ["Bike"]],
    ["interest on the savings", start("in"), [from(savings)], ["Bike"]],
    ["lent from the savings", start("move"), [from(savings), to(ravi)], ["Bike"]],
    ["between two savings", start("move"), [from(savings), to(deposit)], []],
    ["spent from the bank", start("out"), [from(bank)], []],
    ["to a card", start("move"), [from(bank), to(card)], []],
    ["to nowhere yet", start("move"), [from(bank)], []],
  ] as const)("are there only where the savings change: %s", (_, draft, actions, expected) => {
    expect(names(after(draft, ...actions))).toEqual(expected)
  })

  it("have one that has ended while the entry is of it", () => {
    const draft = after(start("out"), from(savings))
    expect(names({ ...draft, goalId: trip })).toEqual(["Bike", "Trip"])
  })
})

describe("the goal of an entry", () => {
  const put = after(start("move"), from(bank), to(savings), forBike)

  it("stays while it still changes the savings, and turned round it comes out of the goal", () => {
    expect(put.goalId).toBe(bike)
    expect(after(put, to(deposit)).goalId).toBe(bike)
    expect(after(put, { do: "swap" }).goalId).toBe(bike)
  })

  it("is gone once the savings do not change", () => {
    expect(after(put, to(card)).goalId).toBeNull()
    expect(after(put, { do: "mode", mode: "out" }).goalId).toBeNull()
    expect(after(put, { do: "goal", goalId: null }).goalId).toBeNull()
  })

  it("is there when the entry is opened again", async () => {
    const world = await openMoney(inside)
    const input = readyEntry({ ...put, ...withAmount }, await known(world))
    if (input === null) throw new Error("it is not ready")
    await world.saveEntry(input)
    const [entry] = (await world.entries({ show: "all", search: "", amounts: "shown" })).entries
    expect(entry && draftOf(entry).goalId).toBe(bike)
  })

  it("goes with what is planned, so that each of its entries has it", async () => {
    const draft = after(put, {
      do: "repeat",
      repeat: { unit: "month", every: 1 },
    })
    const now = await known(app)
    expect(sendingOf({ ...draft, ...withAmount }, now.lists, now.snapshot)).toMatchObject({
      as: "plan",
      input: { goalId: bike, toAccountId: savings },
    })
  })
})

describe("saving for a goal in one tap", () => {
  it("goes from the usual account into the savings", async () => {
    const now = await known(app)
    const draft = draftForGoal(bike, 1_000_00, now, idOf("new"))
    expect(draft).toMatchObject({ mode: "move", accountId: bank, toAccountId: savings })
    if (draft === null) throw new Error("there is nowhere to save")
    expect(readyEntry(draft, now)).toMatchObject({
      ...{ kind: "move", accountId: bank, toAccountId: savings },
      ...{ amount: 1_000_00, goalId: bike, date: "2026-12-25", version: 0 },
    })
  })

  it("is not ready without an amount", async () => {
    const now = await known(app)
    const draft = draftForGoal(bike, null, now, idOf("new"))
    expect(draft).toMatchObject({ goalId: bike })
    expect(draft && readyEntry(draft, now)).toBeNull()
  })

  it("is nothing without savings", async () => {
    const world = await openMoney({
      ...inside,
      accounts: [accountRow("Main bank")],
      balanceChecks: [checkRow("Main bank", 0)],
    })
    expect(draftForGoal(bike, 1_000_00, await known(world), idOf("new"))).toBeNull()
  })

  it("asks first when the bank was checked today", async () => {
    const world = await openMoney({
      ...inside,
      balanceChecks: [
        checkRow("Main bank", 5_000_00, { date: "2026-12-25" }),
        checkRow("Savings", 0),
        checkRow("Deposit", 0),
        checkRow("Everyday card", 0),
        checkRow("Ravi", 0),
      ],
    })
    const now = await known(world)
    const draft = draftForGoal(bike, 1_000_00, now, idOf("new"))
    expect(draft && readyEntry(draft, now)).toBeNull()
  })

  it("asks first when the same transfer is planned", async () => {
    const plan = itemRow("To savings", {
      ...({ entryKind: "move", label: "move", toAccountId: savings } as const),
      ...{ amount: 1_000_00, startsOn: "2026-12-25", goalId: bike },
    })
    const now = await known(await openMoney({ ...inside, items: [plan] }))
    const draft = draftForGoal(bike, 1_000_00, now, idOf("new"))
    expect(draft && readyEntry(draft, now)).toBeNull()
  })
})

describe("an entry that pays what repeats for a goal", () => {
  const plan = (goalId: string, change: object = {}) =>
    itemRow("To savings", {
      ...({ entryKind: "move", label: "move", toAccountId: savings } as const),
      ...{ amount: 1_000_00, startsOn: "2026-12-25", goalId, ...change },
    })
  const put = { ...after(start("move"), from(bank), to(savings)), ...withAmount }
  const withPlan = async (goalId: string) =>
    known(await openMoney({ ...inside, items: [plan(goalId)] }))
  type Known = Awaited<ReturnType<typeof withPlan>>
  const sent = (draft: Draft, now: Known) =>
    sendingOf(withGoal(draft, now), now.lists, now.snapshot)
  const say = (is: boolean, { snapshot }: Known): DraftAction => {
    const [offer] = askedOf(put, snapshot).offers
    if (offer === undefined) throw new Error("nothing is asked")
    return { do: "pays", match: offer.match, is }
  }

  it("is for that goal as well, also for one that has ended", async () => {
    for (const goalId of [bike, trip]) {
      const now = await withPlan(goalId)
      const shown = withGoal(put, now)
      expect(goalsFor(shown, now.lists).map(({ id }) => id)).toContain(goalId)
      expect(sent(put, now)).toMatchObject({ as: "settle", input: { entry: { goalId } } })
    }
  })

  it("is for none once somebody says that it does not pay it", async () => {
    const now = await withPlan(bike)
    const draft = after(withGoal(put, now), say(false, now))
    expect(sent(draft, now)).toMatchObject({ as: "entry", input: { goalId: null } })
  })

  it("is for what somebody picked, a goal or none", async () => {
    const now = await withPlan(trip)
    const picked = after(put, forBike)
    expect(sent(picked, now)).toMatchObject({ as: "settle", input: { entry: { goalId: bike } } })
    const none = after(withGoal(put, now), { do: "goal", goalId: null })
    expect(sent(none, now)).toMatchObject({ as: "settle", input: { entry: { goalId: null } } })
  })

  it("asks anew after it went where no goal is", async () => {
    const now = await withPlan(bike)
    const none = after(put, { do: "goal", goalId: null }, to(card), to(savings))
    expect(sent(none, now)).toMatchObject({ as: "settle", input: { entry: { goalId: bike } } })
  })

  it("keeps the goal in sight while another amount is typed", async () => {
    const now = await withPlan(bike)
    const emptied = { ...withGoal(put, now), keypad: keypadOf(0) }
    const cleared = { ...emptied, keypad: { ...emptied.keypad, written: "" } }
    expect(withGoal(cleared, now).goalId).toBe(bike)
  })
})
