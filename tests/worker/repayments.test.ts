import { describe, expect, it } from "vitest"
import { findCards } from "../../src/modules/decisions/domain"
import { doubtsAbout, draftForPlan, draftOf, letsGo } from "../../src/modules/entry/domain"
import {
  entryFrom,
  type EntryInput,
  settlePersonInput,
  type SettlePersonInput,
} from "../../src/modules/money/domain"
import {
  type ItemInput,
  type MoneySnapshot,
  repeatingIn,
  type SaveItemInput,
  safeToSpend,
  stillHappens,
  withEntry,
} from "../../src/modules/timeline/domain"
import { addDays, type DateKey } from "../../src/shared/date"
import { newId } from "../../src/shared/id"
import {
  accountRow,
  categoryOf,
  checkRow,
  formOf,
  goalRow,
  idOf,
  itemRow,
  personRow,
  startCategories,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { expectTooLate } from "../helpers/too-late"
import type { MoneyApp } from "../memory/money-app"
import { moneyWorlds, refusal } from "./money-worlds"

const [bank, other, ravi, meena] = [
  ...[idOf("Main bank"), idOf("Other bank"), idOf("Ravi"), idOf("Meena")],
] as const
const today = "2026-12-25"
const day = "2027-01-05"
const changed = "Something else is open by now. Look at the amount and save it again."

/* I owe Ravi ₹3,000 and plan to pay it back, with ₹33,000 in the bank and a cushion of ₹10,000. So
   ₹20,000 is safe to spend, however the ₹3,000 leave. */
describe.each(moneyWorlds)("what is planned once to pay somebody back, in %s", (_, open) => {
  const start = (
    items: ReturnType<typeof itemRow>[] = [],
    [toRavi, toMeena]: readonly [number, number] = [-3_000_00, 0],
  ) =>
    open({
      accountTypes: startTypes,
      accounts: [
        ...[accountRow("Main bank"), accountRow("Other bank", { position: 1, counts: false })],
        ...[personRow("Ravi"), personRow("Meena")],
      ],
      balanceChecks: [
        ...[checkRow("Main bank", 33_000_00), checkRow("Other bank", 9_000_00)],
        ...[checkRow("Ravi", toRavi), checkRow("Meena", toMeena)],
      ],
      categories: startCategories,
      items,
    })
  const later = (app: MoneyApp) => {
    app.clock.now += 60_000
  }
  const nights = async (app: MoneyApp, days: number) => {
    app.clock.today = addDays(app.clock.today, days)
    app.clock.now += days * 86_400_000
    return app.assumeBills()
  }
  const back = (amount: number, change: Partial<EntryInput> = {}): EntryInput => ({
    ...{ id: newId(), version: 0, kind: "move", accountId: bank, toAccountId: ravi, amount },
    ...{ date: today, note: "", categoryId: null, beforeCheck: false, toBeforeCheck: false },
    ...change,
  })
  const enteredFrom = (typed: EntryInput) => entryFrom(typed, null, { now: 1, checksOf: () => [] })
  const pay = async (app: MoneyApp, amount: number, change: Partial<EntryInput> = {}) => {
    later(app)
    const entry = back(amount, { date: app.clock.today, ...change })
    return { ...(await app.saveEntry(entry)), entry }
  }
  /** The same entry with something else in it. */
  const correct = async (app: MoneyApp, { entry }: { entry: EntryInput }, change: object) => {
    later(app)
    const version = (await app.rows("transactions")).find(({ id }) => id === entry.id)?.version
    return app.saveEntry({ ...entry, version: version ?? 0, ...change })
  }
  const plan = async (
    app: MoneyApp,
    name: string,
    amount: number,
    change: Partial<SaveItemInput> = {},
  ) => {
    later(app)
    const row = itemRow(name, {
      ...{ entryKind: "move", label: "move", accountId: bank, toAccountId: ravi, amount },
      rule: { repeats: "once" },
    })
    const form = { ...formOf(row, day), version: 0, ...change }
    return { ...(await app.saveItem(form)), form }
  }
  const startPlanned = async (startsOn: DateKey = day, amount = 3_000_00) => {
    const app = await start()
    const { form } = await plan(app, "Back to Ravi", amount, { startsOn })
    return { app, form }
  }
  /** What the form of a plan sends when only this was touched. */
  const formNow = async (app: MoneyApp, id: string, change: Partial<ItemInput> = {}) => {
    const row = (await app.rows("items")).find((one) => one.id === id)
    if (row === undefined) throw new Error("no such plan")
    const form: ItemInput = { ...formOf(row, row.startsOn), ...change }
    if (change.amount === undefined) delete form.amount
    return form
  }
  const change = async (app: MoneyApp, id: string, part: Partial<ItemInput>) => {
    later(app)
    return app.saveItem(await formNow(app, id, part))
  }
  const end = async (app: MoneyApp, id: string) => {
    later(app)
    return app.endItem({ id, version: (await formNow(app, id)).version })
  }
  const plannedIn = ({ items, today: now }: MoneySnapshot) =>
    items.filter((state) => stillHappens(state, now)).map(({ item }) => [item.name, item.amount])
  const planned = async (app: MoneyApp) => plannedIn(await app.snapshot())
  const safe = async (app: MoneyApp) => safeToSpend(await app.snapshot()).amount
  const inBank = async (app: MoneyApp) => (await app.account("Main bank")).balance
  const expectLeft = async (app: MoneyApp, left: number, isSafe = 20_000_00) => {
    expect(await planned(app)).toEqual(left === 0 ? [] : [["Back to Ravi", left]])
    expect(await safe(app)).toBe(isSafe)
  }

  it("is refused with its entry when that lends nothing any more", async () => {
    // I owe Ravi ₹3,000. To give them ₹500 only pays some of it back.
    const app = await start()
    const entry = back(500_00)
    const row = itemRow("Ravi pays back", {
      ...{ id: entry.id, entryKind: "move", label: "move", accountId: ravi, toAccountId: bank },
      ...{ amount: 500_00, rule: { repeats: "once" } },
    })
    const sent = app.saveItem({ ...formOf(row, day), version: 0, entry })
    expect(await refusal(sent)).toBe("Nothing comes back of this any more. Look at it again.")
    expect([await app.rows("items"), await app.rows("transactions")]).toEqual([[], []])
  })

  it("A2: is not taken again when all of it was paid early", async () => {
    const { app } = await startPlanned()
    await app.undo(await pay(app, 3_000_00))
    await expectLeft(app, 3_000_00)
    await pay(app, 3_000_00)
    await expectLeft(app, 0)
    await nights(app, 12)
    expect(await inBank(app)).toBe(30_000_00)
  })

  it("A8: has the rest left after a part, and of two the earlier one, whoever pays", async () => {
    const { app } = await startPlanned()
    await pay(app, 1_000_00)
    await expectLeft(app, 2_000_00)
    const split = await start()
    await plan(split, "First", 1_500_00, { accountId: other })
    await plan(split, "Second", 1_500_00, { startsOn: "2027-01-10" })
    await pay(split, 1_000_00)
    expect(new Map((await planned(split)) as [string, number][])).toEqual(
      new Map([
        ["First", 500_00],
        ["Second", 1_500_00],
      ]),
    )
    // The rest of the first leaves an account that is not to spend from.
    expect(await safe(split)).toBe(20_500_00)
  })

  it("A9: comes back when an earlier payment was less after all", async () => {
    const { app } = await startPlanned()
    const first = await pay(app, 2_000_00)
    await pay(app, 1_000_00)
    await expectLeft(app, 0)
    await correct(app, first, { amount: 500_00 })
    await expectLeft(app, 1_500_00)
  })

  it("A10: is paid by whatever moves between them, and nobody is asked", async () => {
    const { app, form } = await startPlanned()
    const typed = enteredFrom(back(3_000_00))
    expect(doubtsAbout(typed, { before: null }, await app.snapshot())).toEqual([])
    await pay(app, 3_000_00, { notFor: [form.id] })
    await expectLeft(app, 0)
  })

  it("A12: is not taken as paid overnight, also not the rest after a part", async () => {
    const { app } = await startPlanned("2026-12-26")
    await pay(app, 1_000_00)
    await nights(app, 3)
    await expectLeft(app, 2_000_00)
    expect(await inBank(app)).toBe(32_000_00)
    expect(await app.rows("settlements")).toEqual([])
  })

  it("A13: comes back when a payment is less after its day has passed", async () => {
    const { app } = await startPlanned("2026-12-26")
    const paid = await pay(app, 3_000_00)
    await nights(app, 2)
    await expectLeft(app, 0)
    await correct(app, paid, { amount: 2_000_00 })
    await expectLeft(app, 1_000_00)
  })

  it("A14: knows a part that was paid more than two months ago", async () => {
    const { app } = await startPlanned("2027-03-10")
    await pay(app, 1_000_00)
    await nights(app, 70)
    await expectLeft(app, 2_000_00)
  })

  it("A15: is paid once when it was moved while a form for it was open", async () => {
    const { app, form } = await startPlanned("2026-12-26")
    await change(app, form.id, { startsOn: day })
    await pay(app, 3_000_00, { fills: form.id })
    await expectLeft(app, 0)
    // The way in which any other item is paid is not one of a plan.
    const old = { itemId: form.id, date: "2026-12-26", result: "paid" } as const
    expect(await refusal(app.settle(old))).toBe(
      "This pays somebody back. Record what was paid as an entry.",
    )
    expect(await inBank(app)).toBe(30_000_00)
  })

  it("A16: asks on its day, and for the rest three days after a part", async () => {
    const { app } = await startPlanned("2026-12-26")
    await pay(app, 500_00)
    const asks = async () =>
      findCards(await app.home(), String).filter(({ key }) => key.startsWith("plan:")).length
    expect(await asks()).toBe(0)
    await nights(app, 1)
    expect(await asks()).toBe(1)
    await pay(app, 500_00)
    expect(await asks()).toBe(0)
    await nights(app, 2)
    expect(await asks()).toBe(0)
    await nights(app, 1)
    expect(await asks()).toBe(1)
    await expectLeft(app, 2_000_00)
  })

  it("A17: a part of it can be turned to pay something else that is planned", async () => {
    const monthly = itemRow("Rent to Ravi", {
      ...{ entryKind: "move", label: "move", toAccountId: ravi, amount: 1_000_00 },
      ...{ startsOn: today, rule: { repeats: "month", every: 1, day: 25 } },
    })
    const app = await start([monthly])
    await plan(app, "Back to Ravi", 3_000_00)
    const { entry } = await pay(app, 1_000_00, { notFor: [monthly.id] })
    later(app)
    const about = { itemId: monthly.id, date: today, result: "paid" } as const
    await app.settle({ ...about, entry: { ...entry, version: 1, notFor: undefined } })
    expect(await app.rows("settlements")).toMatchObject([{ transactionId: entry.id }])
    expect(await planned(app)).toContainEqual(["Back to Ravi", 2_000_00])
  })

  it("A18: does not come back once it was skipped, whatever its parts become", async () => {
    const { app, form } = await startPlanned()
    const part = await pay(app, 1_000_00)
    const ended = await end(app, form.id)
    expect(await planned(app)).toEqual([])
    await correct(app, part, { amount: 500_00 })
    expect(await planned(app)).toEqual([])
    await expectTooLate(app, ended)
  })

  it("A18: is paid by Call it even, and has only that left by which a part was less", async () => {
    const { app, form } = await startPlanned(today)
    const part = await pay(app, 1_000_00)
    later(app)
    await app.settlePerson({
      ...{ id: newId(), personId: ravi, balance: -2_000_00 },
      categoryId: categoryOf("Other income").id,
      ends: [{ itemId: form.id, due: today, amount: 2_000_00 }],
    })
    await expectLeft(app, 0, 22_000_00)
    await correct(app, part, { amount: 500_00 })
    await expectLeft(app, 500_00, 22_000_00)
  })

  it("A19: what paid all of it can be deleted, and it is there again", async () => {
    const { app, form } = await startPlanned()
    await change(app, form.id, { startsOn: "2027-01-02" })
    const { entry } = await pay(app, 3_000_00, { fills: form.id })
    const stored = await app.entry({ id: entry.id })
    if (stored.entry === null) throw new Error("not stored")
    expect(letsGo(draftOf(stored.entry), await app.snapshot(), { isDeleted: true })).toBeNull()
    await app.removeEntry({ id: entry.id, version: 1 })
    await expectLeft(app, 3_000_00)
  })

  it.each([
    ["It is done", (id: string) => id],
    ["Paid back", () => ravi],
  ])("A20: refuses what %s filled in when a part was paid since", async (_name, fills) => {
    const { app, form } = await startPlanned(today)
    await pay(app, 1_000_00)
    const old = pay(app, 3_000_00, { fills: fills(form.id) })
    expect(await refusal(old)).toBe(changed)
    await expectLeft(app, 2_000_00)
    await pay(app, 2_000_00, { fills: fills(form.id) })
    await expectLeft(app, 0)
    expect(await inBank(app)).toBe(30_000_00)
  })

  it.each([
    ["turned round", { accountId: ravi, toAccountId: bank }],
    ["made to repeat", { rule: { repeats: "week", every: 1 } }],
  ] as const)(
    "refuses an old form for a plan that was %s on another device",
    async (_name, then) => {
      const { app, form } = await startPlanned(today)
      await change(app, form.id, then)
      expect(await planned(app)).toEqual([["Back to Ravi", 3_000_00]])
      const all = { fills: form.id, notFor: [form.id] }
      expect(await refusal(pay(app, 3_000_00, all))).toBe(changed)
      expect(await refusal(plan(app, "Again", 3_000_00, { fills: form.id }))).toBe(changed)
      expect(await app.rows("transactions")).toEqual([])
      expect(await inBank(app)).toBe(33_000_00)
    },
  )

  it.each([
    ["It is done", (id: string) => id],
    ["Paid back", () => ravi],
  ])("A47: takes %s into a loan for what is owed there, and no more", async (_name, fills) => {
    const loan = accountRow("Bike loan", { typeId: typeOf("Loan").id, position: 1 })
    const app = await open({
      ...{ accountTypes: startTypes, accounts: [accountRow("Main bank"), loan, personRow("Ravi")] },
      balanceChecks: [
        ...[checkRow("Main bank", 33_000_00), checkRow("Bike loan", -1_000_00)],
        checkRow("Ravi", 5_000_00),
      ],
      categories: startCategories,
      items: [
        itemRow("Bike loan payment", {
          ...{ entryKind: "move", label: "loan", toAccountId: loan.id, seriesId: loan.id },
          ...{ rateBps: 0, amount: 500_00, startsOn: "2027-01-05" },
        }),
      ],
    })
    const sides = { accountId: ravi, toAccountId: loan.id }
    const { form } = await plan(app, "Ravi pays back", 5_000_00, { ...sides, startsOn: today })
    const all = { ...sides, fills: fills(form.id) }
    expect(await refusal(pay(app, 5_000_00, all))).toBe(changed)
    expect(await refusal(pay(app, 900_00, all))).toBe(changed)
    await pay(app, 1_000_00, all)
    expect((await app.account("Bike loan")).balance).toBe(0)
    expect(await planned(app)).toContainEqual(["Ravi pays back", 4_000_00])
    // Another account takes the rest.
    await pay(app, 4_000_00, { ...all, toAccountId: bank })
    expect((await app.lists()).people).toMatchObject([{ name: "Ravi", balance: 0 }])
  })

  it("A64: refuses an old form for a plan into a loan that comes from the bank by now", async () => {
    const loan = accountRow("Bike loan", { typeId: typeOf("Loan").id, position: 1 })
    const app = await open({
      ...{ accountTypes: startTypes, accounts: [accountRow("Main bank"), loan, personRow("Ravi")] },
      balanceChecks: [
        ...[checkRow("Main bank", 33_000_00), checkRow("Bike loan", -9_000_00)],
        checkRow("Ravi", 7_000_00),
      ],
      categories: startCategories,
      items: [
        itemRow("Bike loan payment", {
          ...{ entryKind: "move", label: "loan", toAccountId: loan.id, seriesId: loan.id },
          ...{ rateBps: 0, amount: 500_00, startsOn: "2027-01-05" },
        }),
      ],
    })
    const sides = { accountId: ravi, toAccountId: loan.id }
    const { form } = await plan(app, "Ravi pays back", 2_000_00, { ...sides, startsOn: today })
    await change(app, form.id, { accountId: bank })
    expect(await refusal(pay(app, 2_000_00, { ...sides, fills: form.id }))).toBe(changed)
    await nights(app, 1)
    expect((await app.account("Bike loan")).balance).toBe(-7_000_00)
    expect((await app.lists()).people).toMatchObject([{ name: "Ravi", balance: 7_000_00 }])
  })

  it("A23: refuses a filled amount for a day to come once it was paid, and stores it once", async () => {
    const app = await start([], [3_000_00, 0])
    const sides = { accountId: ravi, toAccountId: bank }
    const { entry } = await pay(app, 3_000_00, sides)
    const all = { ...sides, fills: ravi }
    expect(await refusal(plan(app, "Ravi pays back", 3_000_00, all))).toBe(changed)
    expect(await app.rows("items")).toEqual([])
    await app.removeEntry({ id: entry.id, version: 1 })
    const { form } = await plan(app, "Ravi pays back", 3_000_00, all)
    await pay(app, 1_000_00, sides)
    expect(await app.saveItem(form)).toMatchObject({ changeId: null })
    expect(await planned(app)).toEqual([["Ravi pays back", 2_000_00]])
  })

  it("A24: is paid for the goal that it was planned for, also when that has ended", async () => {
    const goa = goalRow("Goa trip", { opening: 9_000_00 })
    const saved = accountRow("Savings", { typeId: typeOf("Savings").id })
    const app = await open({
      ...{ accountTypes: startTypes, accounts: [saved, personRow("Ravi")] },
      balanceChecks: [checkRow("Savings", 9_000_00), checkRow("Ravi", -3_000_00)],
      ...{ categories: startCategories, goals: [goa] },
    })
    const sides = { accountId: saved.id, goalId: goa.id }
    const { form } = await plan(app, "Back to Ravi", 3_000_00, { ...sides, startsOn: today })
    const [state] = (await app.snapshot()).items
    if (state === undefined) throw new Error("no plan")
    const about = { id: newId(), today } as const
    expect(draftForPlan(state.item, about)).toMatchObject({ goalId: goa.id, goalChosen: true })
    expect(draftForPlan({ ...state.item, goalId: null }, about)).toMatchObject({
      goalChosen: false,
    })
    await app.endGoal({ id: goa.id, version: 1 })
    await pay(app, 3_000_00, { accountId: saved.id, fills: form.id })
    expect(await app.rows("transactions")).toMatchObject([{ goalId: goa.id }])
  })

  it("A25: is a transfer of what is left once another person pays it", async () => {
    const { app, form } = await startPlanned()
    await pay(app, 1_000_00)
    await change(app, form.id, { accountId: meena })
    const active = (await app.rows("items")).filter(({ status }) => status === "active")
    expect(active).toMatchObject([{ accountId: meena, amount: 2_000_00, since: null }])
    // Nothing leaves the bank for it.
    await expectLeft(app, 2_000_00, 22_000_00)
    await pay(app, 500_00)
    await expectLeft(app, 2_000_00, 21_500_00)
  })

  it("A28: is ended by Call it even when less than a rupee is left", async () => {
    const { app, form } = await startPlanned(today)
    await pay(app, 2_999_50)
    const input = {
      ...{ id: newId(), personId: ravi, balance: -50 },
      categoryId: categoryOf("Other income").id,
      ends: [{ itemId: form.id, due: today, amount: 50 }],
    } satisfies SettlePersonInput
    expect(settlePersonInput.safeParse(input).success).toBe(true)
    await app.settlePerson(input)
    expect(await planned(app)).toEqual([])
  })

  it("A20: stores such an amount once when the request comes twice, and any that was typed", async () => {
    const { app, form } = await startPlanned(today)
    const { entry } = await pay(app, 3_000_00, { fills: form.id })
    expect(await app.saveEntry(entry)).toMatchObject({ changeId: null })
    await pay(app, 1_000_00)
    expect(await inBank(app)).toBe(29_000_00)
  })

  it("A21: keeps its amount when only its day changes and a part is less by then", async () => {
    const { app, form } = await startPlanned()
    const part = await pay(app, 1_000_00)
    const shown = await formNow(app, form.id, { startsOn: "2027-01-08" })
    await correct(app, part, { amount: 500_00 })
    await app.saveItem(shown)
    await expectLeft(app, 2_500_00)
  })

  it("A22: is what was left when it repeats for a while", async () => {
    const { app, form } = await startPlanned()
    await pay(app, 1_000_00)
    await change(app, form.id, { rule: { repeats: "week", every: 1 } })
    await change(app, form.id, { rule: { repeats: "once" } })
    await expectLeft(app, 2_000_00)
  })

  it("B1: what was said of its days while it repeated is said of nothing that it becomes", async () => {
    const { app, form } = await startPlanned(today, 800_00)
    await change(app, form.id, { rule: { repeats: "week", every: 1 } })
    await app.settle({ itemId: form.id, date: today, result: "reopened" })
    await change(app, form.id, { rule: { repeats: "once" } })
    const again = (await app.rows("items")).find(
      ({ since, status }) => since !== null && status === "active",
    )
    // Something else, to somebody who has nothing open.
    await change(app, again?.id ?? "", { toAccountId: meena, amount: 800_00 })
    await nights(app, 1)
    expect(await inBank(app)).toBe(32_200_00)
  })

  it("N5: what paid one person can pay the other, with a plan for each", async () => {
    const app = await start([], [-3_000_00, -1_000_00])
    await plan(app, "Back to Ravi", 3_000_00)
    await plan(app, "Back to Meena", 1_000_00, { toAccountId: meena })
    const paid = await pay(app, 1_000_00)
    await correct(app, paid, { toAccountId: meena })
    await expectLeft(app, 3_000_00, 19_000_00)
    expect(await app.rows("settlements")).toEqual([])
  })

  it("N7: takes the first amount again only when so much is open", async () => {
    const { app, form } = await startPlanned()
    await pay(app, 1_000_00)
    expect(await refusal(change(app, form.id, { amount: 3_000_00 }))).toBe(
      "This is more than is open with Ravi and has no day yet.",
    )
    await expectLeft(app, 2_000_00)
    await pay(app, 1_000_00, { accountId: ravi, toAccountId: bank })
    await change(app, form.id, { amount: 3_000_00 })
    await expectLeft(app, 3_000_00)
  })

  it("N8: pays no more than is open when something else goes to them in the same night", async () => {
    const monthly = itemRow("Rent to Ravi", {
      ...{ entryKind: "move", label: "move", toAccountId: ravi, amount: 1_000_00 },
      ...{ startsOn: "2026-12-26", rule: { repeats: "month", every: 1, day: 26 } },
    })
    const app = await start([monthly])
    await plan(app, "Back to Ravi", 3_000_00, { startsOn: "2026-12-26" })
    await nights(app, 1)
    await nights(app, 1)
    expect(await inBank(app)).toBe(32_000_00)
    expect(await planned(app)).toContainEqual(["Back to Ravi", 2_000_00])
  })

  it("N13: a preview opens no old bill by the day of a plan", async () => {
    const rent = itemRow("Rent", { startsOn: "2026-08-25" })
    const app = await start([{ ...rent, rule: { repeats: "month", every: 1, day: 25 } }])
    await plan(app, "Back to Ravi", 3_000_00, { startsOn: today })
    const before = await app.snapshot()
    const now = enteredFrom(back(900_00))
    const old = { ...now, kind: "out", toAccountId: null, itemId: rent.id } as const
    const said = withEntry(before, { before: { ...old, date: "2026-08-25" }, after: now })
    const settled = ({ items }: MoneySnapshot) => items.map(({ settlements }) => settlements)
    expect(settled(said)).toEqual(settled(before))
  })

  it("N14, N16: is as it was when a payment of it went to somebody else", async () => {
    const { app } = await startPlanned()
    const part = await pay(app, 1_000_00)
    await correct(app, part, { toAccountId: meena })
    // What was paid is with Meena, so it is gone, and Ravi still gets all of it.
    await expectLeft(app, 3_000_00, 19_000_00)
  })

  it("N16: leaves a part with the one who had it when it goes to somebody else", async () => {
    const app = await start([], [-3_000_00, -5_000_00])
    const { form } = await plan(app, "Back to Ravi", 3_000_00)
    await pay(app, 1_000_00)
    await change(app, form.id, { toAccountId: meena })
    await expectLeft(app, 2_000_00)
    await pay(app, 2_000_00)
    await expectLeft(app, 2_000_00, 18_000_00)
  })

  it.each([
    ["another person", { toAccountId: meena }],
    ["a payment each week", { rule: { repeats: "week", every: 1 } }],
  ] as const)("N18: is not made %s with an amount that is another one by now", async (_, part) => {
    const app = await start([], [-3_000_00, -5_000_00])
    const { form } = await plan(app, "Back to Ravi", 3_000_00)
    const paid = await pay(app, 1_000_00)
    const shown = await formNow(app, form.id, { ...part, shown: 2_000_00 })
    await correct(app, paid, { amount: 500_00 })
    expect(await refusal(app.saveItem(shown))).toBe(changed)
    await expectLeft(app, 2_500_00)
    await change(app, form.id, { ...part, shown: 2_500_00 })
    expect(await planned(app)).toEqual([["Back to Ravi", 2_500_00]])
  })

  describe("that was a payment each week before", () => {
    const rule = { repeats: "week", every: 1 } as const
    const move = { entryKind: "move", label: "move", categoryId: null } as const
    const sides = { accountId: bank, toAccountId: ravi, amount: 800_00 }
    const weekly = itemRow("To Ravi", { ...move, ...sides, startsOn: today, rule })
    const once = { rule: { repeats: "once" } } as const
    const last = async (app: MoneyApp) => {
      const rows = (await app.rows("items")).filter(({ status }) => status === "active")
      const row = rows.find(({ endsOn }) => endsOn === null)
      if (row === undefined) throw new Error("nothing goes on")
      return row.id
    }

    it("B7: is no payment each week again from a day that is paid", async () => {
      const app = await start([weekly])
      const entry = back(800_00)
      await app.settle({ itemId: weekly.id, date: today, result: "paid", entry })
      await change(app, weekly.id, { ...once, startsOn: "2027-01-01" })
      const again = change(app, await last(app), { rule, startsOn: today })
      expect(await refusal(again)).toBe(
        "A later date of it is settled already. Choose a day after that.",
      )
      await change(app, await last(app), { rule, startsOn: "2027-01-01" })
      await nights(app, 1)
      expect(await inBank(app)).toBe(32_200_00)
    })

    it("B8: forgets that a day had not gone out, and Undo knows it again", async () => {
      const app = await start([weekly])
      await app.settle({ itemId: weekly.id, date: today, result: "reopened" })
      const waiting = await app.rows("settlements")
      const saved = await change(app, weekly.id, { ...once, startsOn: today })
      expect(await app.rows("settlements")).toEqual([])
      await app.undo(saved)
      expect(await app.rows("settlements")).toMatchObject(waiting.map(({ id }) => ({ id })))
      await change(app, weekly.id, { ...once, startsOn: today })
      await change(app, await last(app), { ...once, toAccountId: meena, startsOn: "2026-12-26" })
      await change(app, await last(app), { startsOn: today })
      await nights(app, 1)
      // A transfer to a person to whom nothing is owed goes out on its day.
      expect(await inBank(app)).toBe(32_200_00)
    })

    it("B8: leaves the days that were open before it", async () => {
      const app = await start([{ ...weekly, startsOn: "2026-12-18" }])
      await app.settle({ itemId: weekly.id, date: "2026-12-18", result: "reopened" })
      await change(app, weekly.id, { ...once, startsOn: today })
      expect(await app.rows("settlements")).toMatchObject([{ date: "2026-12-18" }])
    })
  })

  it("can be changed and ended after it was moved to an earlier day", async () => {
    const { app, form } = await startPlanned()
    await change(app, form.id, { startsOn: "2026-12-26" })
    await nights(app, 2)
    expect(repeatingIn(await app.snapshot())).toMatchObject([{ changesOn: "2026-12-26" }])
    // The day that it waits since can stay while something else changes.
    await change(app, form.id, { name: "To Ravi" })
    await change(app, form.id, { startsOn: "2026-12-30" })
    expect(await planned(app)).toEqual([["To Ravi", 3_000_00]])
    await end(app, form.id)
    expect(await planned(app)).toEqual([])
  })

  it("is planned for no more than is open and has no day", async () => {
    const app = await start()
    const tooMuch = "This is more than is open with Ravi and has no day yet."
    expect(await refusal(plan(app, "All of it", 3_000_01))).toBe(tooMuch)
    await plan(app, "A half", 1_500_00)
    expect(await refusal(plan(app, "The rest", 1_600_00))).toBe(tooMuch)
    await plan(app, "The rest", 1_500_00)
    expect(await safe(app)).toBe(20_000_00)
  })

  it("is not paid by what was there before it, or came with it", async () => {
    const app = await start()
    await pay(app, 1_000_00)
    const { form } = await plan(app, "Back to Ravi", 2_000_00)
    await expectLeft(app, 2_000_00)
    await end(app, form.id)
    const entry = back(1_000_00, { accountId: ravi, toAccountId: bank })
    await plan(app, "Again", 3_000_00, { id: entry.id, ...{ entry } })
    expect(await planned(app)).toEqual([["Again", 3_000_00]])
  })

  it("leaves its parts with what was said first when it is said anew, not with the next plan", async () => {
    const app = await start([], [-9_000_00, 0])
    const { form } = await plan(app, "First", 1_500_00)
    await plan(app, "Second", 1_500_00, { startsOn: "2027-01-10" })
    const part = await pay(app, 1_000_00)
    const second = ["Second", 1_500_00]
    await change(app, form.id, { amount: 400_00 })
    expect(await planned(app)).toEqual(expect.arrayContaining([["First", 400_00], second]))
    await end(app, form.id)
    expect(await planned(app)).toEqual([second])
    await correct(app, part, { amount: 200_00 })
    expect(await planned(app)).toEqual([second])
  })

  it("keeps what is left of both when it is moved behind another one", async () => {
    const app = await start([], [-9_000_00, 0])
    const { form } = await plan(app, "First", 1_500_00)
    await plan(app, "Second", 1_500_00, { startsOn: "2027-01-10" })
    await pay(app, 1_000_00)
    await change(app, form.id, { startsOn: "2027-01-15" })
    expect(await planned(app)).toEqual(
      expect.arrayContaining([
        ["First", 500_00],
        ["Second", 1_500_00],
      ]),
    )
  })

  it("B5: comes back on its old day when it was moved behind another one and a part is taken back", async () => {
    const app = await start([], [-9_000_00, 0])
    const { form } = await plan(app, "First", 1_500_00)
    await plan(app, "Second", 1_500_00, { startsOn: "2027-01-10" })
    const before = await safe(app)
    const part = await pay(app, 1_000_00)
    await change(app, form.id, { startsOn: "2027-01-15" })
    await correct(app, part, { amount: 400_00 })
    const days = async () =>
      (await app.snapshot()).items
        .filter(({ item }) => item.amount > 0)
        .map(({ item }) => [item.startsOn, item.amount])
        .sort()
    expect(await days()).toEqual([
      ["2027-01-05", 600_00],
      ["2027-01-10", 1_500_00],
      ["2027-01-15", 500_00],
    ])
    expect(await safe(app)).toBe(before)
    // It can be moved back to its old day beside the part that was paid.
    await change(app, form.id, { startsOn: day })
    expect((await days()).map(([startsOn]) => startsOn)).toEqual([day, day, "2027-01-10"])
  })

  it("B9: keeps what was paid after it ended with the plan that goes on", async () => {
    const meals = { ...categoryOf("Food"), id: idOf("Meals"), name: "Meals", nameKey: "meals" }
    const app = await start()
    const { id, version, kind, name, icon } = categoryOf("Food")
    if (icon === null) throw new Error("no icon")
    const food = { id, version, kind, name, icon, budget: null, smaller: [] }
    await app.saveCategory({ ...food, smaller: [{ id: meals.id, name: "Meals" }] })
    const { form } = await plan(app, "First", 1_500_00, { categoryId: meals.id })
    await plan(app, "Second", 1_500_00, { startsOn: "2027-01-10" })
    await end(app, form.id)
    await pay(app, 1_500_00)
    expect(await planned(app)).toEqual([])
    later(app)
    const now = (await app.rows("categories")).find((one) => one.id === id)
    await app.saveCategory({ ...food, version: now?.version ?? 0 })
    expect(await planned(app)).toEqual([])
  })

  it("does not come back by what is borrowed later, and is put away after a year", async () => {
    const { app } = await startPlanned("2026-12-26")
    await pay(app, 3_000_00)
    await pay(app, 5_000_00, { accountId: ravi, toAccountId: bank })
    expect(await planned(app)).toEqual([])
    await nights(app, 366)
    expect(await app.rows("items")).toMatchObject([{ status: "active" }])
    expect(await nights(app, 1)).toEqual({ settled: 1 })
    expect(await app.rows("items")).toMatchObject([{ status: "ended" }])
  })

  it("is not put away in the night in which something is open again", async () => {
    const lend = itemRow("Lend", {
      ...({ entryKind: "move", label: "move", accountId: bank, toAccountId: meena } as const),
      ...{ amount: 2_000_00, rule: { repeats: "once" }, startsOn: "2027-01-10" },
    })
    const app = await start([lend], [0, 0])
    const { entry } = await pay(app, 3_000_00, { toAccountId: meena })
    await plan(app, "Meena pays back", 3_000_00, { accountId: meena, toAccountId: bank })
    // It was never lent.
    await app.removeEntry({ id: entry.id, version: 1 })
    expect(await planned(app)).toEqual([["Lend", 2_000_00]])
    // The app was not open for so long that both happen in one run.
    await nights(app, 400)
    expect(await planned(app)).toEqual([["Meena pays back", 2_000_00]])
  })

  it("does not keep its account from being closed once nothing is left of it", async () => {
    const app = await start([], [-3_000_00, 0])
    await plan(app, "Back to Ravi", 3_000_00, { accountId: other })
    await pay(app, 3_000_00)
    await pay(app, 9_000_00, { accountId: other, toAccountId: bank })
    const { id, version } = await app.account("Other bank")
    await app.closeAccount({ id, version, insteadId: bank })
    expect(await app.rows("items")).toMatchObject([{ status: "ended" }])
  })

  it("waits for a friend, and no figure counts on it before it is there", async () => {
    const app = await start([], [3_000_00, 0])
    const sides = { accountId: ravi, toAccountId: bank }
    const { form } = await plan(app, "Ravi pays back", 3_000_00, { ...sides, startsOn: today })
    expect(await safe(app)).toBe(23_000_00)
    await nights(app, 2)
    expect(await safe(app)).toBe(23_000_00)
    await pay(app, 3_000_00, { ...sides, fills: form.id })
    expect(await safe(app)).toBe(26_000_00)
    expect(await planned(app)).toEqual([])
  })

  it("fills in the card and the Add screen with what is left", async () => {
    const { app } = await startPlanned(today)
    await pay(app, 1_000_00)
    const [state] = (await app.snapshot()).items
    if (state === undefined) throw new Error("no plan")
    const draft = draftForPlan(state.item, { id: newId(), today })
    expect(draft).toMatchObject({ accountId: bank, toAccountId: ravi, date: today, filled: true })
    expect(draft.keypad.written).toBe("2000")
  })
})
