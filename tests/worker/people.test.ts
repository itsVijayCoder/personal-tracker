import { beforeEach, describe, expect, it } from "vitest"
import { findCards } from "../../src/modules/decisions/domain"
import { askedOf, draftOf, draftToSettle, letsGo } from "../../src/modules/entry/domain"
import {
  type EntryChange,
  type MoneySnapshot,
  openPeople,
  payingBack,
  safeToSpend,
  stillHappens,
  withEntry,
} from "../../src/modules/timeline/domain"
import { newId } from "../../src/shared/id"
import {
  accountRow,
  categoryOf,
  checkRow,
  formOf,
  idOf,
  itemRow,
  personRow,
  startCategories,
  startTypes,
} from "../fixtures/lists"
import { checkFor, expectedOn } from "../helpers/check-balance"
import type { MoneyApp } from "../memory/money-app"
import { inD1, moneyWorlds, refusal } from "./money-worlds"

const ravi = idOf("Ravi")
const lent = (date: `${number}-${number}-${number}`) => ({
  id: newId(),
  version: 0,
  kind: "move" as const,
  accountId: idOf("Main bank"),
  toAccountId: ravi,
  amount: 1_370_00,
  date,
  note: "",
  categoryId: categoryOf("Food").id,
  beforeCheck: false,
  toBeforeCheck: false,
})

describe.each(moneyWorlds)("people in %s", (_, open) => {
  let app: MoneyApp

  beforeEach(async () => {
    app = await open({
      accountTypes: startTypes,
      accounts: [accountRow("Main bank")],
      balanceChecks: [checkRow("Main bank", 5_000_00)],
      categories: startCategories,
    })
  })
  const balance = async () => (await app.lists()).people.find(({ id }) => id === ravi)?.balance

  it("start with nothing open", async () => {
    await app.savePerson({ id: ravi, name: "Ravi" })
    const { people, accounts } = await app.lists()
    expect(people).toEqual([{ id: ravi, version: 1, name: "Ravi", holder: "person", balance: 0 }])
    expect(accounts.map(({ name }) => name)).toEqual(["Main bank"])
  })

  it("owe what they were lent, also before they were added", async () => {
    await app.savePerson({ id: ravi, name: "Ravi" })
    await app.saveEntry(lent("2026-12-25"))
    await app.saveEntry(lent("2024-02-29"))
    expect(await balance()).toBe(2_740_00)
  })

  it("are added once when the request comes twice", async () => {
    await app.savePerson({ id: ravi, name: "Ravi" })
    expect(await app.savePerson({ id: ravi, name: "Ravi" })).toEqual({ changeId: null })
    expect((await app.lists()).people).toHaveLength(1)
  })

  it("have names of their own, but an account may have the same", async () => {
    await app.savePerson({ id: ravi, name: "Ravi" })
    expect(await refusal(app.savePerson({ id: newId(), name: " ravi " }))).toBe(
      "You already have somebody with that name.",
    )
    expect(await refusal(app.savePerson({ id: newId(), name: "Main bank" }))).toBe("stored")
  })

  it("go with Undo", async () => {
    await app.undo(await app.savePerson({ id: ravi, name: "Ravi" }))
    expect((await app.lists()).people).toEqual([])
  })
})

it("somebody who was lent something since cannot be undone in the database", async () => {
  const app = await inD1({
    accountTypes: startTypes,
    accounts: [accountRow("Main bank")],
    balanceChecks: [checkRow("Main bank", 0)],
  })
  const added = await app.savePerson({ id: ravi, name: "Ravi" })
  await app.saveEntry({ ...lent("2026-12-25"), categoryId: null })
  await expect(app.undo(added)).rejects.toMatchObject({ code: "conflict" })
  expect((await app.lists()).people).toMatchObject([{ balance: 1_370_00 }])
})

describe.each(moneyWorlds)("Call it even in %s", (_, open) => {
  const bank = idOf("Main bank")
  const moved = "This was changed somewhere else in the meantime."
  const other = categoryOf("Other").id
  const otherIncome = categoryOf("Other income").id
  const paysBack = {
    ...({ entryKind: "move", label: "move", accountId: ravi, toAccountId: bank } as const),
    ...({ rule: { repeats: "once" }, startsOn: "2027-01-05", amount: 1_000_00 } as const),
  }
  /** Ravi owes this much, or is owed when below zero, with what is planned. */
  const owing = (balance: number, items: ReturnType<typeof itemRow>[] = []) =>
    open({
      accountTypes: startTypes,
      accounts: [accountRow("Main bank"), personRow("Ravi"), personRow("Meena")],
      balanceChecks: [
        checkRow("Main bank", 5_000_00),
        checkRow("Ravi", balance),
        checkRow("Meena", 200_00),
      ],
      categories: startCategories,
      items,
    })
  const even = (balance: number, change: object = {}) => ({
    ...{ id: newId(), personId: ravi, balance, ends: [] },
    categoryId: balance > 0 ? other : otherIncome,
    ...change,
  })
  const planned = { itemId: idOf("Ravi pays back"), due: "2027-01-05", amount: 1_000_00 } as const
  const balances = async (app: MoneyApp) =>
    Object.fromEntries((await app.lists()).people.map(({ name, balance }) => [name, balance]))

  it("is an expense of the person who owes you", async () => {
    const app = await owing(1_370_00)
    await app.settlePerson(even(1_370_00))
    expect(await balances(app)).toEqual({ Ravi: 0, Meena: 200_00 })
    expect(await app.rows("transactions")).toMatchObject([
      {
        ...{ kind: "out", accountId: ravi, toAccountId: null, amount: 1_370_00 },
        ...{ date: "2026-12-25", categoryId: other, note: "", assumed: false },
      },
    ])
    expect((await app.account("Main bank")).balance).toBe(5_000_00)
  })

  it("is income to the person whom you owe", async () => {
    const app = await owing(-800_00)
    await app.settlePerson(even(-800_00))
    expect((await balances(app)).Ravi).toBe(0)
    expect(await app.rows("transactions")).toMatchObject([
      { kind: "in", accountId: ravi, amount: 800_00, categoryId: otherIncome },
    ])
  })

  it("stores nothing when another amount is open by now", async () => {
    const app = await owing(1_370_00)
    expect(await refusal(app.settlePerson(even(1_000_00)))).toBe(moved)
    expect(await refusal(app.settlePerson(even(-1_370_00)))).not.toBe("stored")
    expect(await app.rows("transactions")).toEqual([])
  })

  it("asks for a person and a category that fits", async () => {
    const app = await owing(1_370_00)
    expect(await refusal(app.settlePerson(even(1_370_00, { categoryId: otherIncome })))).toBe(
      "Other income is for income. Pick another one.",
    )
    const notOne = app.settlePerson(even(5_000_00, { personId: bank }))
    expect(await refusal(notOne)).toBe("This was deleted somewhere else in the meantime.")
  })

  it("stores the same request once", async () => {
    const app = await owing(1_370_00)
    const input = even(1_370_00)
    await app.settlePerson(input)
    expect(await app.settlePerson(input)).toMatchObject({ changeId: null })
    expect(await app.rows("transactions")).toHaveLength(1)
  })

  it("ends what was planned to pay it back, and one Undo gives back both", async () => {
    const items = [itemRow("Ravi pays back", paysBack)]
    const app = await owing(1_370_00, items)
    const before = await app.snapshot()
    expect(await refusal(app.settlePerson(even(1_370_00)))).toBe(moved)
    const said = await app.settlePerson(even(1_370_00, { ends: [planned] }))
    expect((await app.snapshot()).items).toEqual([])
    await app.undo(said)
    expect(await balances(app)).toEqual({ Ravi: 1_370_00, Meena: 200_00 })
    const back = await app.snapshot()
    expect(back.items.map(({ item }) => item)).toEqual(before.items.map(({ item }) => item))
  })

  it("does not end what somebody has not seen as it is now", async () => {
    const app = await owing(1_370_00, [itemRow("Ravi pays back", paysBack)])
    for (const change of [{ due: "2027-01-06" }, { amount: 900_00 }, { itemId: newId() }]) {
      const said = app.settlePerson(even(1_370_00, { ends: [{ ...planned, ...change }] }))
      expect(await refusal(said)).toBe(moved)
    }
    expect(await app.rows("items")).toHaveLength(1)
  })

  it("leaves what goes the other way, and what is planned with somebody else", async () => {
    const lend = { ...paysBack, accountId: bank, toAccountId: ravi }
    const app = await owing(1_370_00, [
      itemRow("Lend more", lend),
      itemRow("Meena pays back", { ...paysBack, accountId: idOf("Meena") }),
    ])
    await app.settlePerson(even(1_370_00))
    expect((await app.snapshot()).items.map(({ item }) => item.name).toSorted()).toEqual([
      "Lend more",
      "Meena pays back",
    ])
  })

  it("ends what you pay back each month, and keeps what was paid", async () => {
    const monthly = itemRow("Paying Ravi", {
      ...{ entryKind: "move", label: "move", toAccountId: ravi, amount: 500_00 },
      startsOn: "2026-11-05",
    })
    const app = await owing(-800_00, [monthly])
    await app.assumeBills()
    const due = "2027-01-05"
    const ends = [{ itemId: monthly.id, due, amount: 500_00 }]
    await app.settlePerson(even(-800_00, { ends }))
    expect(await app.rows("items")).toMatchObject([{ status: "active", endsOn: "2027-01-04" }])
    app.clock.today = due
    expect((await app.snapshot()).items.flatMap(({ item }) => item.endsOn)).not.toContain(null)
  })

  it("lets go of a day that is over on which nobody paid", async () => {
    const late = itemRow("Ravi pays back", { ...paysBack, startsOn: "2026-12-20" })
    const app = await owing(1_370_00, [late])
    const ends = [{ ...planned, due: "2026-12-20" as const }]
    const said = await app.settlePerson(even(1_370_00, { ends }))
    expect(await app.rows("settlements")).toMatchObject([{ date: "2026-12-20", result: "skipped" }])
    await app.undo(said)
    expect(await app.rows("settlements")).toEqual([])
  })

  it("lets go of one that somebody opened again, and of all that come after", async () => {
    const monthly = itemRow("Paying Ravi", {
      ...{ entryKind: "move", label: "move", toAccountId: ravi, amount: 500_00 },
      startsOn: "2026-12-05",
    })
    const app = await owing(-800_00, [monthly])
    await app.assumeBills()
    await app.settle({ itemId: monthly.id, date: "2026-12-05", result: "reopened" })
    const ends = [{ itemId: monthly.id, due: "2026-12-05" as const, amount: 500_00 }]
    await app.settlePerson(even(-800_00, { ends }))
    expect(await app.rows("settlements")).toMatchObject([{ date: "2026-12-05", result: "skipped" }])
    expect(await app.rows("items")).toMatchObject([{ endsOn: "2027-01-04" }])
  })

  it("does not change what is safe to spend", async () => {
    const app = await owing(1_370_00, [itemRow("Ravi pays back", paysBack)])
    const safe = async () => safeToSpend(await app.snapshot()).amount
    const before = await safe()
    await app.settlePerson(even(1_370_00, { ends: [planned] }))
    expect(await safe()).toBe(before)
  })
})

/* I owe Ravi ₹3,000 and pay it back on 5 January, or before, in parts or not at all. */
describe.each(moneyWorlds)("what is planned once with a person, in %s", (_, open) => {
  const bank = idOf("Main bank")
  /** What was planned to pay back what was open then. Other plans name no `paysBack`. */
  const payBack = (name: string, amount: number, change: object = {}) =>
    itemRow(name, {
      ...({ entryKind: "move", label: "move", accountId: bank, toAccountId: ravi } as const),
      ...({ rule: { repeats: "once" }, startsOn: "2027-01-05", amount } as const),
      ...{ paysBack: amount, ...change },
    })
  const owed = (balance: number, items: ReturnType<typeof itemRow>[]) =>
    open({
      accountTypes: startTypes,
      accounts: [
        accountRow("Main bank"),
        accountRow("Other bank", { position: 1, counts: false }),
        personRow("Ravi"),
      ],
      balanceChecks: [
        checkRow("Main bank", 33_000_00),
        checkRow("Other bank", 0),
        checkRow("Ravi", balance),
      ],
      categories: startCategories,
      items,
    })
  const paid = (amount: number, change: object = {}) => ({
    ...{ ...lent("2026-12-25"), amount, categoryId: null, ...change },
  })
  /** What is still to come of it, or waits. */
  const plannedIn = ({ items, today }: MoneySnapshot) =>
    items.filter((state) => stillHappens(state, today)).map(({ item }) => [item.name, item.amount])
  const planned = async (app: MoneyApp) => plannedIn(await app.snapshot())
  const safe = async (app: MoneyApp) => safeToSpend(await app.snapshot()).amount

  it("ends when everything is paid back before its day, and comes back with Undo", async () => {
    const app = await owed(-3_000_00, [payBack("Back to Ravi", 3_000_00)])
    const before = await app.snapshot()
    const was = await safe(app)
    const saved = await app.saveEntry(paid(3_000_00))
    expect(await planned(app)).toEqual([])
    // The same ₹3,000 left, only earlier.
    expect(await safe(app)).toBe(was)
    app.clock.today = "2027-01-06"
    app.clock.now = Date.parse("2027-01-06T06:00:00Z")
    await app.assumeBills()
    expect((await app.account("Main bank")).balance).toBe(30_000_00)
    expect((await app.lists()).people).toMatchObject([{ balance: 0 }])
    app.clock.today = "2026-12-25"
    app.clock.now = Date.parse("2026-12-25T06:00:00Z")
    await app.undo(saved)
    expect((await app.snapshot()).items.map(({ item }) => item)).toEqual(
      before.items.map(({ item }) => item),
    )
  })

  it("is what is left after a part of it", async () => {
    const app = await owed(-3_000_00, [payBack("Back to Ravi", 3_000_00)])
    const was = await safe(app)
    await app.saveEntry(paid(1_000_00))
    expect(await planned(app)).toEqual([["Back to Ravi", 2_000_00]])
    expect(await safe(app)).toBe(was)
  })

  it("goes by its days when it is split", async () => {
    const app = await owed(-3_000_00, [
      payBack("Second half", 1_500_00, { startsOn: "2027-02-05" }),
      payBack("First half", 1_500_00),
    ])
    await app.saveEntry(paid(1_000_00))
    expect(await planned(app)).toEqual(
      expect.arrayContaining([
        ["First half", 1_500_00],
        ["Second half", 500_00],
      ]),
    )
    await app.saveEntry(paid(1_500_00))
    expect(await planned(app)).toEqual([["First half", 500_00]])
  })

  it("follows when they pay you back early, or what was lent is deleted", async () => {
    const back = { accountId: ravi, toAccountId: bank }
    const app = await owed(0, [payBack("Ravi pays back", 800_00, back)])
    const { id } = paid(0)
    await app.saveEntry(paid(800_00, { id }))
    expect(await planned(app)).toEqual([["Ravi pays back", 800_00]])
    const [row] = await app.rows("transactions")
    await app.removeEntry({ id, version: row?.version ?? 0 })
    expect(await planned(app)).toEqual([])
  })

  it("follows when what was lent is taken back with Undo", async () => {
    const app = await owed(0, [])
    const lent800 = await app.saveEntry(paid(800_00))
    const back = payBack("Ravi pays back", 800_00, { accountId: ravi, toAccountId: bank })
    await app.saveItem({ ...formOf(back, "2027-01-05"), id: newId(), version: 0 })
    await app.undo(lent800)
    expect((await app.lists()).people).toMatchObject([{ balance: 0 }])
    expect(await planned(app)).toEqual([])
  })

  it("stays when it was more than that before, as it lends then", async () => {
    const app = await owed(-500_00, [payBack("Lend to Ravi", 2_000_00, { paysBack: null })])
    await app.saveEntry(paid(500_00))
    expect(await planned(app)).toEqual([["Lend to Ravi", 2_000_00]])
  })

  it("stays when it repeats, as only a person can say what it is for then", async () => {
    const monthly = payBack("Each month", 1_000_00, {
      ...{ rule: { repeats: "month", every: 1, day: 5 }, paysBack: null },
    })
    const app = await owed(-3_000_00, [monthly])
    await app.saveEntry(paid(3_000_00))
    expect(await planned(app)).toEqual([["Each month", 1_000_00]])
  })

  /* In four days, near enough to be what an entry of today is for. */
  const soon = "2026-12-29"
  const back = payBack("Back to Ravi", 3_000_00, { startsOn: soon })
  const settle = (app: MoneyApp, entry?: ReturnType<typeof paid>, date = back.startsOn) =>
    app.settle({ itemId: back.id, date, result: "paid", ...(entry && { entry }) })
  const goTo = (app: MoneyApp, day: `${number}-${number}-${number}`) => {
    app.clock.today = day
    app.clock.now = Date.parse(`${day}T06:00:00Z`)
  }
  const balances = async (app: MoneyApp) => [
    (await app.account("Main bank")).balance,
    (await app.lists()).people[0]?.balance,
  ]
  const stateIn = async (app: MoneyApp, id: string, version?: number) => {
    const row = (await app.rows("transactions")).find((one) => one.id === id)
    if (row === undefined) throw new Error("no such entry")
    return { ...row, version: version ?? row.version }
  }

  it("still has the rest to come when a part of it is paid as this one", async () => {
    const app = await owed(-3_000_00, [back])
    const before = await app.snapshot()
    const entry = paid(2_600_00)
    await settle(app, entry)
    expect(await planned(app)).toEqual([["Back to Ravi", 400_00]])
    expect(await safe(app)).toBe(safeToSpend(before).amount)
    const after = { ...(await stateIn(app, entry.id)), itemId: back.id }
    const said = withEntry(before, { after, due: soon })
    expect(await planned(app)).toEqual(plannedIn(said))
    expect(safeToSpend(said)).toEqual(safeToSpend(await app.snapshot()))
    // Nobody has said that the rest went out, so it waits.
    goTo(app, "2026-12-30")
    await app.assumeBills()
    expect(await balances(app)).toEqual([30_400_00, -400_00])
    expect(await planned(app)).toEqual([["Back to Ravi", 400_00]])
    await app.settle({ itemId: back.id, date: soon, result: "paid" })
    expect(await balances(app)).toEqual([30_000_00, 0])
  })

  /** The same change on the screen, before the server has answered. */
  const saidIn = async (app: MoneyApp, before: MoneySnapshot, change: EntryChange) => {
    const [said, now] = [withEntry(before, change), await app.snapshot()]
    expect(plannedIn(said)).toEqual(plannedIn(now))
    expect(safeToSpend(said)).toEqual(safeToSpend(now))
  }
  /** Of ₹3,000 in four days, ₹2,600 is paid today, and maybe the last ₹400 as well. */
  const inParts = async (amounts: number[], items = [back], balance = -3_000_00) => {
    const app = await owed(balance, items)
    const parts = amounts.map((amount) => paid(amount, { id: newId() }))
    for (const part of parts) await settle(app, part)
    const [part, last] = parts
    if (part === undefined) throw new Error("no part")
    return { app, part, last }
  }

  it("takes a part from the instalment that it was said to pay, whoever pays the other", async () => {
    const other = payBack("Later", 3_000_00)
    const app = await owed(-6_000_00, [
      { ...back, accountId: idOf("Other bank") },
      { ...other, startsOn: "2026-12-31" },
    ])
    const before = await app.snapshot()
    const entry = paid(2_600_00, { accountId: idOf("Other bank") })
    await settle(app, entry)
    expect(await planned(app)).toEqual(
      expect.arrayContaining([
        ["Back to Ravi", 400_00],
        ["Later", 3_000_00],
      ]),
    )
    expect(await safe(app)).toBe(safeToSpend(before).amount)
    const after = { ...(await stateIn(app, entry.id)), itemId: back.id }
    await saidIn(app, before, { after, due: soon })
  })

  it("comes back when a part that somebody paid before the last one was less", async () => {
    const { app, part } = await inParts([2_600_00, 400_00])
    expect(await planned(app)).toEqual([])
    const [before, was] = [await app.snapshot(), await safe(app)]
    const known = await stateIn(app, part.id)
    await app.saveEntry({ ...part, version: 1, amount: 1_600_00 })
    expect(await planned(app)).toEqual([["Back to Ravi", 1_000_00]])
    expect(await safe(app)).toBe(was)
    await saidIn(app, before, { before: known, after: { ...known, amount: 1_600_00 } })
    // All of it is paid again once the part is what it was.
    await app.saveEntry({ ...part, version: 2 })
    expect(await planned(app)).toEqual([])
  })

  it("comes back when a part of it is deleted or went to somebody else", async () => {
    const { app, part, last } = await inParts([2_600_00, 400_00])
    const [before, known] = [await app.snapshot(), await stateIn(app, part.id)]
    // Only the last one ends it, so only of that one somebody has to say what becomes of it.
    const asks = async (id: string) =>
      letsGo(draftOf(await stateIn(app, id)), before, { isDeleted: true })?.name ?? null
    expect([await asks(part.id), await asks(last?.id ?? "")]).toEqual([null, "Back to Ravi"])
    const { changeId } = await app.removeEntry({ id: part.id, version: 1 })
    expect(await planned(app)).toEqual([["Back to Ravi", 2_600_00]])
    await saidIn(app, before, { before: known })
    await app.undo({ changeId: changeId ?? "" })
    expect(await planned(app)).toEqual([])
    const { version } = await stateIn(app, part.id)
    await app.saveEntry({ ...part, version, toAccountId: idOf("Other bank") })
    expect(await planned(app)).toEqual([["Back to Ravi", 2_600_00]])
    expect((await stateIn(app, part.id)).itemId).toBeNull()
  })

  it("comes back when what was paid beside it was less after all", async () => {
    const app = await owed(-3_000_00, [back])
    const other = paid(1_000_00, { id: newId() })
    await app.saveEntry(other)
    await settle(app, paid(2_000_00, { id: newId() }))
    expect(await planned(app)).toEqual([])
    const [before, was] = [await app.snapshot(), await safe(app)]
    const known = await stateIn(app, other.id)
    await app.saveEntry({ ...other, version: 1, amount: 400_00 })
    expect(await planned(app)).toEqual([["Back to Ravi", 600_00]])
    expect(await safe(app)).toBe(was)
    await saidIn(app, before, { before: known, after: { ...known, amount: 400_00 } })
  })

  it("stays as it stood when another payment is something else, after a part of it", async () => {
    const { app, part } = await inParts([2_600_00])
    const before = await app.snapshot()
    const other = paid(400_00, { id: newId(), notFor: [back.id] })
    await app.saveEntry(other)
    expect(await planned(app)).toEqual([["Back to Ravi", 400_00]])
    expect(await safe(app)).toBe(safeToSpend(before).amount - 400_00)
    await saidIn(app, before, { after: await stateIn(app, other.id), notFor: [back.id] })
    // The part that was for it is still a part of it.
    await app.saveEntry({ ...part, version: 1, amount: 1_600_00 })
    expect(await planned(app)).toEqual([["Back to Ravi", 1_400_00]])
  })

  it("pays what was left of it then, when another payment is something else", async () => {
    const app = await owed(-3_000_00, [back])
    await app.saveEntry(paid(2_600_00, { id: newId(), notFor: [back.id] }))
    expect(await planned(app)).toEqual([["Back to Ravi", 3_000_00]])
    const next = await owed(-3_000_00, [back])
    await next.saveEntry(paid(1_000_00, { id: newId() }))
    await next.saveEntry(paid(2_000_00, { id: newId(), notFor: [back.id] }))
    expect(await planned(next)).toEqual([["Back to Ravi", 2_000_00]])
    goTo(next, "2026-12-30")
    await next.assumeBills()
    expect(await balances(next)).toEqual([28_000_00, 2_000_00])
  })

  it("keeps its parts when its name, day or amount changes, or it ends", async () => {
    const { app, part } = await inParts([1_000_00])
    const row = async () => {
      const found = (await app.rows("items")).find(({ endsOn }) => endsOn === null)
      if (found === undefined) throw new Error("no such item")
      return found
    }
    const form = async (amount: number) => ({
      ...{ ...formOf(await row(), "2026-12-31"), name: "Ravi again", amount },
    })
    await app.saveItem(await form(2_000_00))
    expect(await planned(app)).toEqual([["Ravi again", 2_000_00]])
    await app.saveEntry({ ...part, version: 1, amount: 400_00 })
    expect(await planned(app)).toEqual([["Ravi again", 2_600_00]])
    await app.saveItem(await form(1_500_00))
    expect(await planned(app)).toEqual([["Ravi again", 1_500_00]])
    const { id, version } = await row()
    const { changeId, deleted } = await app.endItem({ id, version })
    expect([await planned(app), deleted]).toEqual([[], false])
    await app.undo({ changeId: changeId ?? "" })
    expect(await planned(app)).toEqual([["Ravi again", 1_500_00]])
  })

  it("asks about the rest some days after its day, also when the part came ahead of it", async () => {
    const { app } = await inParts([2_600_00])
    const waits = async () =>
      findCards(await app.home(), String).filter(({ key }) => key.startsWith("waits:"))
    goTo(app, "2026-12-31")
    expect(await waits()).toEqual([])
    goTo(app, "2027-01-01")
    expect(await waits()).toMatchObject([{ key: `waits:${back.id}:${soon}`, due: soon }])
  })

  it("comes back when it was confirmed in a check, and what was paid beside it was less", async () => {
    const today = payBack("Back to Ravi", 3_000_00, { startsOn: "2026-12-25" })
    const app = await owed(-3_000_00, [today])
    const other = paid(1_000_00, { id: newId() })
    await app.saveEntry(other)
    const check = { accountId: bank, amount: 30_000_00 }
    const answers = { "Back to Ravi": true }
    await app.checkBalance(checkFor(await app.snapshot(), check, { answers }))
    expect(await balances(app)).toEqual([30_000_00, 0])
    expect(await planned(app)).toEqual([])
    const { version } = await stateIn(app, other.id)
    await app.saveEntry({ ...other, version, amount: 400_00 })
    expect(await planned(app)).toEqual([["Back to Ravi", 600_00]])
  })

  it("comes back when a part of it was less, also once its day passed with nothing left", async () => {
    const app = await owed(-3_000_00, [back])
    const part = paid(2_000_00, { id: newId() })
    await app.saveEntry(paid(1_000_00, { id: newId() }))
    await settle(app, part)
    goTo(app, "2026-12-30")
    await app.assumeBills()
    const [before, was] = [await app.snapshot(), await safe(app)]
    const known = await stateIn(app, part.id)
    await app.saveEntry({ ...part, version: known.version, amount: 1_000_00 })
    expect(await planned(app)).toEqual([["Back to Ravi", 1_000_00]])
    expect(await safe(app)).toBe(was)
    await saidIn(app, before, { before: known, after: { ...known, amount: 1_000_00 } })
  })

  it("does not come back once somebody skipped the rest of it, whatever its parts become", async () => {
    const { app, part } = await inParts([1_000_00])
    await app.settle({ itemId: back.id, date: soon, result: "skipped" })
    const [before, known] = [await app.snapshot(), await stateIn(app, part.id)]
    await app.saveEntry({ ...part, version: known.version, amount: 600_00 })
    expect(await planned(app)).toEqual([])
    expect(await balances(app)).toEqual([32_400_00, -2_400_00])
    await saidIn(app, before, { before: known, after: { ...known, amount: 600_00 } })
    await app.removeEntry({ id: part.id, version: known.version + 1 })
    expect(await planned(app)).toEqual([])
  })

  it("does not come back after Call it even on a day that waited", async () => {
    const { app, part } = await inParts([1_000_00])
    goTo(app, "2026-12-30")
    await app.assumeBills()
    await app.settlePerson({
      ...{ id: newId(), personId: ravi, balance: -2_000_00 },
      categoryId: startCategories.find(({ name }) => name === "Other income")?.id ?? "",
      ends: [{ itemId: back.id, due: soon, amount: 2_000_00 }],
    })
    const [before, known] = [await app.snapshot(), await stateIn(app, part.id)]
    await app.saveEntry({ ...part, version: known.version, amount: 800_00 })
    expect(await planned(app)).toEqual([])
    expect((await app.lists()).people).toMatchObject([{ balance: -200_00 }])
    await saidIn(app, before, { before: known, after: { ...known, amount: 800_00 } })
  })

  it("that was moved is paid on its new day only, and what paid it can be deleted", async () => {
    const { app, part } = await inParts([3_000_00])
    await app.saveEntry({ ...part, version: 1, amount: 1_000_00 })
    await app.saveItem({ ...formOf(back, "2027-01-02"), version: 1, amount: 2_000_00 })
    const moved = (await app.rows("items")).find(({ endsOn }) => endsOn === null)
    const last = paid(2_000_00, { id: newId() })
    const day = { itemId: moved?.id ?? "", date: "2027-01-02", result: "paid" } as const
    await app.settle({ ...day, entry: last })
    // From a screen that still shows its old day.
    for (const entry of [paid(2_000_00, { id: newId() }), undefined]) {
      await expect(settle(app, entry)).rejects.toThrow("It does not happen on this day.")
    }
    expect(await balances(app)).toEqual([30_000_00, 0])
    const known = await stateIn(app, last.id)
    expect(letsGo(draftOf(known), await app.snapshot(), { isDeleted: true })?.name).toBe(back.name)
    await app.removeEntry({ id: last.id, version: known.version, bill: "reopened" })
    expect(await planned(app)).toEqual([["Back to Ravi", 2_000_00]])
  })

  it("says before it is saved what an old part changes, also after months", async () => {
    const { app, part } = await inParts([2_000_00, 1_000_00])
    goTo(app, "2027-03-31")
    await app.assumeBills()
    const [before, was] = [await app.snapshot(), await safe(app)]
    const known = await stateIn(app, part.id)
    await app.saveEntry({ ...part, version: known.version, amount: 1_000_00 })
    expect(await planned(app)).toEqual([["Back to Ravi", 1_000_00]])
    expect(await safe(app)).toBe(was)
    await saidIn(app, before, { before: known, after: { ...known, amount: 1_000_00 } })
  })

  it("is paid once when it was moved to another day after its payment was less", async () => {
    const { app, part } = await inParts([3_000_00])
    await app.saveEntry({ ...part, version: 1, amount: 1_000_00 })
    await app.saveItem({ ...formOf(back, "2027-01-02"), version: 1, amount: 2_000_00 })
    expect(await planned(app)).toEqual([["Back to Ravi", 2_000_00]])
    const moved = (await app.rows("items")).find(({ endsOn }) => endsOn === null)
    const [before, last] = [await app.snapshot(), paid(2_000_00, { id: newId() })]
    const day = { itemId: moved?.id ?? "", date: "2027-01-02" } as const
    await app.settle({ ...day, result: "paid", entry: last })
    expect(await balances(app)).toEqual([30_000_00, 0])
    expect(await planned(app)).toEqual([])
    const after = { ...(await stateIn(app, last.id)), itemId: day.itemId }
    await saidIn(app, before, { after, due: day.date })
    await app.saveEntry({ ...last, version: 1, amount: 500_00 })
    expect(await planned(app)).toEqual([["Back to Ravi", 1_500_00]])
  })

  it("asks about the rest some days after the last part, also when it was opened again before", async () => {
    const plan = payBack("Back to Ravi", 3_000_00, { startsOn: "2026-12-26" })
    const app = await owed(-3_000_00, [plan])
    const waits = async () =>
      findCards(await app.home(), String).filter(({ key }) => key.startsWith("waits:"))
    goTo(app, "2026-12-27")
    await app.assumeBills()
    const day = { itemId: plan.id, date: "2026-12-26" } as const
    await app.settle({ ...day, result: "reopened" })
    goTo(app, "2026-12-30")
    expect(await waits()).toHaveLength(1)
    await settle(app, paid(1_000_00, { date: "2026-12-30" }), day.date)
    expect(await waits()).toEqual([])
    goTo(app, "2027-01-02")
    expect(await waits()).toHaveLength(1)
  })

  it.each([[[2_000_00]], [[2_000_00, 1_000_00]]])(
    "lets a part of it (%j) pay something else that is planned, once it went there",
    async (amounts) => {
      const other = idOf("Other bank")
      const move = payBack("To the other bank", 2_000_00, { toAccountId: other, paysBack: null })
      const {
        app,
        part,
        last = part,
      } = await inParts(amounts, [back, { ...move, startsOn: "2026-12-26" }])
      const [before, known] = [await app.snapshot(), await stateIn(app, last.id)]
      const { version, amount } = known
      const entry = { ...last, version, toAccountId: other }
      const bill = last === part ? {} : ({ bill: "reopened" } as const)
      await app.settle({
        ...({ itemId: move.id, date: "2026-12-26", result: "paid" } as const),
        entry: { ...entry, ...bill },
      })
      const rest = last === part ? 3_000_00 : amount
      expect(await planned(app)).toEqual([["Back to Ravi", rest]])
      expect((await app.lists()).people).toMatchObject([{ balance: 0 - rest }])
      const after = { ...known, toAccountId: other, itemId: move.id }
      await saidIn(app, before, { before: known, after, due: "2026-12-26" })
    },
  )

  it.each([
    ["all", 1_000_00, "reopened"],
    ["all", 1_000_00, "skipped"],
    ["a part", 3_000_00, "reopened"],
  ] as const)(
    "gives back %s of ₹%i when its payment was to somebody else, whom you owe as well (%s)",
    async (_, amount, bill) => {
      const meena = idOf("Meena")
      const plan = { ...back, amount, paysBack: amount }
      const toMeena = payBack("Back to Meena", 1_000_00, { toAccountId: meena, startsOn: soon })
      const app = await open({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank"), personRow("Ravi"), personRow("Meena")],
        balanceChecks: [
          checkRow("Main bank", 33_000_00),
          checkRow("Ravi", 0 - amount),
          checkRow("Meena", -1_000_00),
        ],
        categories: startCategories,
        items: [plan, toMeena],
      })
      const entry = paid(1_000_00)
      await settle(app, entry)
      const isAll = amount === entry.amount
      await app.settle({
        ...({ itemId: toMeena.id, date: soon, result: "paid" } as const),
        entry: { ...entry, version: 1, toAccountId: meena, ...(isAll && { bill }) },
      })
      expect(await planned(app)).toEqual(bill === "skipped" ? [] : [["Back to Ravi", amount]])
      const stillOpen = (await app.lists()).people.map(({ name, balance }) => [name, balance])
      expect(stillOpen.toSorted()).toEqual([
        ["Meena", 0],
        ["Ravi", 0 - amount],
      ])
    },
  )

  it("has nothing left while something is open with somebody else, whose page still opens", async () => {
    const meena = idOf("Meena")
    const app = await open({
      accountTypes: startTypes,
      accounts: [accountRow("Main bank"), personRow("Ravi"), personRow("Meena")],
      balanceChecks: [
        checkRow("Main bank", 33_000_00),
        checkRow("Ravi", -3_000_00),
        checkRow("Meena", 500_00),
      ],
      categories: startCategories,
      items: [payBack("Back to Ravi", 3_000_00)],
    })
    await app.saveEntry(paid(3_000_00))
    const snapshot = await app.snapshot()
    expect(openPeople(snapshot)).toEqual([{ id: meena, name: "Meena", balance: 500_00, due: null }])
    expect(payingBack(snapshot, { id: meena, balance: 500_00 })).toEqual([])
  })

  it("lends more when all that was planned first is typed again", async () => {
    const app = await owed(-3_000_00, [back])
    await app.saveEntry(paid(1_000_00))
    await app.saveItem({ ...formOf(back, soon), amount: 3_000_00 })
    expect(await planned(app)).toEqual([["Back to Ravi", 3_000_00]])
  })

  it("keeps its parts when it is moved on its own day", async () => {
    const today = payBack("Back to Ravi", 3_000_00, { startsOn: "2026-12-25" })
    const app = await owed(-3_000_00, [today])
    const part = paid(1_000_00)
    await settle(app, part, "2026-12-25")
    await app.saveItem({ ...formOf(today, "2026-12-31"), amount: 2_000_00 })
    expect(await planned(app)).toEqual([["Back to Ravi", 2_000_00]])
    await app.saveEntry({ ...part, version: 1, amount: 600_00 })
    expect(await planned(app)).toEqual([["Back to Ravi", 2_400_00]])
    goTo(app, "2027-01-02")
    await app.assumeBills()
    expect(await balances(app)).toEqual([32_400_00, -2_400_00])
  })

  it("is not woken by what is borrowed later when an old payment of it gets a note", async () => {
    const app = await owed(-3_000_00, [back])
    await app.saveEntry(paid(1_000_00, { id: newId() }))
    goTo(app, "2026-12-30")
    await app.assumeBills()
    expect(await balances(app)).toEqual([30_000_00, 0])
    await app.saveEntry({
      ...paid(500_00, { id: newId(), date: "2026-12-30" }),
      ...{ accountId: ravi, toAccountId: bank },
    })
    const taken = (await app.rows("transactions")).find(({ assumed }) => assumed)
    if (taken === undefined) throw new Error("nothing was assumed")
    const { id, version, date } = taken
    await app.saveEntry({ ...paid(2_000_00, { id, version, date }), note: "By transfer" })
    expect(await planned(app)).toEqual([])
  })

  it("waits for a person with the rest once its day is here", async () => {
    const today = payBack("Back to Ravi", 3_000_00, { startsOn: "2026-12-25" })
    const app = await owed(-3_000_00, [today])
    const before = await app.snapshot()
    const entry = paid(2_600_00)
    await settle(app, entry, "2026-12-25")
    expect(await safe(app)).toBe(safeToSpend(before).amount)
    const after = { ...(await stateIn(app, entry.id)), itemId: back.id }
    const said = withEntry(before, { after, due: "2026-12-25" })
    expect(await planned(app)).toEqual(plannedIn(said))
    goTo(app, "2026-12-27")
    await app.assumeBills()
    expect(await balances(app)).toEqual([30_400_00, -400_00])
    expect(await planned(app)).toEqual([["Back to Ravi", 400_00]])
    const day = { itemId: back.id, date: "2026-12-25" } as const
    await app.settle({ ...day, result: "paid" })
    expect(await balances(app)).toEqual([30_000_00, 0])
  })

  it("stores a part once when the request comes twice", async () => {
    const app = await owed(-3_000_00, [back])
    const entry = paid(2_600_00)
    await settle(app, entry)
    expect((await settle(app, entry)).changeId).toBeNull()
    expect(await app.rows("transactions")).toHaveLength(1)
  })

  it("comes back when what was paid early was less after all, or nothing", async () => {
    const app = await owed(-3_000_00, [payBack("Back to Ravi", 3_000_00)])
    const was = await safe(app)
    const entry = paid(3_000_00)
    await app.saveEntry(entry)
    expect(await planned(app)).toEqual([])
    await app.saveEntry({ ...entry, version: 1, amount: 1_000_00 })
    expect(await planned(app)).toEqual([["Back to Ravi", 2_000_00]])
    expect(await safe(app)).toBe(was)
    await app.removeEntry({ id: entry.id, version: 2 })
    expect(await planned(app)).toEqual([["Back to Ravi", 3_000_00]])
    expect(await safe(app)).toBe(was)
  })

  it("comes back with the rest when the entry that paid it was less after all", async () => {
    const app = await owed(-3_000_00, [back])
    const was = await safe(app)
    const entry = paid(3_000_00)
    await settle(app, entry)
    expect(await planned(app)).toEqual([])
    const before = await app.snapshot()
    const less = { ...entry, version: 1, amount: 1_000_00 }
    const known = await stateIn(app, entry.id)
    await app.saveEntry(less)
    expect(await planned(app)).toEqual([["Back to Ravi", 2_000_00]])
    expect(await safe(app)).toBe(was)
    const change: EntryChange = { before: known, after: { ...known, amount: 1_000_00 } }
    const said = withEntry(before, change)
    expect(await planned(app)).toEqual(plannedIn(said))
    expect(safeToSpend(said)).toEqual(safeToSpend(await app.snapshot()))
  })

  it("stays as a whole when somebody says that the other payment is something else", async () => {
    const app = await owed(-3_000_00, [back])
    const before = await app.snapshot()
    const entry = paid(3_000_00)
    expect(await refusal(app.saveEntry(entry))).toBe("This may be Back to Ravi. Say whether it is.")
    const saved = await app.saveEntry({ ...entry, notFor: [back.id] })
    expect(await planned(app)).toEqual([["Back to Ravi", 3_000_00]])
    expect(await safe(app)).toBe(safeToSpend(before).amount - 3_000_00)
    const said = withEntry(before, {
      after: await stateIn(app, entry.id),
      notFor: [back.id],
    })
    expect(safeToSpend(said)).toEqual(safeToSpend(await app.snapshot()))
    await app.undo(saved)
    expect((await app.snapshot()).items).toEqual(before.items)
  })

  it("is over when its day passes with nothing left, also for what is borrowed later", async () => {
    const app = await owed(-3_000_00, [payBack("Back to Ravi", 3_000_00)])
    await app.saveEntry(paid(3_000_00))
    goTo(app, "2027-01-06")
    await app.assumeBills()
    await app.saveEntry({
      ...paid(500_00, { id: newId(), date: "2027-01-06" }),
      ...{ accountId: ravi, toAccountId: bank },
    })
    expect(await planned(app)).not.toContainEqual(["Back to Ravi", 500_00])
    await app.assumeBills()
    expect(await balances(app)).toEqual([30_500_00, -500_00])
  })

  it("is over in the same night in which another payment brings all of it to nothing", async () => {
    const each = payBack("Each week", 1_500_00, { startsOn: "2026-12-26", paysBack: null })
    const today = payBack("Back to Ravi", 3_000_00, { startsOn: "2026-12-25" })
    const app = await owed(-3_000_00, [today, each])
    const part = paid(1_500_00)
    await settle(app, part, "2026-12-25")
    goTo(app, "2026-12-27")
    await app.assumeBills()
    expect(await balances(app)).toEqual([30_000_00, 0])
    const done = (await app.rows("settlements")).find(({ itemId }) => itemId === today.id)
    expect(done).toMatchObject({ result: "paid", transactionId: part.id })
    expect(await planned(app)).toEqual([])
  })

  it("pays no more than is open when another transfer to them is due on the same day", async () => {
    const each = payBack("Each week", 1_500_00, { startsOn: "2026-12-26", paysBack: null })
    const plan = payBack("Back to Ravi", 3_000_00, { startsOn: "2026-12-26" })
    const app = await owed(-3_000_00, [plan, each])
    goTo(app, "2026-12-27")
    const expected = expectedOn(await app.snapshot(), bank)
    await app.assumeBills()
    expect(await balances(app)).toEqual([30_000_00, 0])
    expect(expected).toBe(30_000_00)
  })

  it("is not over by a payment that only the next run of the job takes", async () => {
    const bills = Array.from({ length: 15 }, (_, index) =>
      itemRow(`Bill ${String(index)}`, {
        ...{ rule: { repeats: "once" }, startsOn: "2026-12-26", amount: 100_00 },
      }),
    )
    const each = payBack("Each week", 3_000_00, { startsOn: "2026-12-27", paysBack: null })
    const plan = payBack("Back to Ravi", 3_000_00, { startsOn: "2026-12-28" })
    const app = await owed(-3_000_00, [...bills, each, plan])
    goTo(app, "2026-12-29")
    await app.assumeBills()
    // The fifteen bills. Nothing is known of the others yet.
    expect((await app.rows("settlements")).map(({ itemId }) => itemId)).not.toContain(plan.id)
    expect(await balances(app)).toEqual([31_500_00, -3_000_00])
    await app.assumeBills()
    expect(await balances(app)).toEqual([28_500_00, 0])
    expect(await planned(app)).toEqual([])
  })

  it("asks nothing of an entry that pays less of it than before, also beside another plan", async () => {
    const app = await owed(-3_000_00, [
      back,
      payBack("Lend to Ravi", 1_000_00, { startsOn: "2026-12-26", paysBack: null }),
    ])
    const entry = paid(3_000_00)
    await settle(app, entry)
    await app.saveEntry({ ...entry, version: 1, amount: 1_000_00 })
    expect(await planned(app)).toEqual(
      expect.arrayContaining([
        ["Back to Ravi", 2_000_00],
        ["Lend to Ravi", 1_000_00],
      ]),
    )
  })

  it("gives way to what was paid instead, also once something else has paid it back", async () => {
    const app = await owed(-3_000_00, [
      payBack("Back to Ravi", 3_000_00, { startsOn: "2026-12-26" }),
    ])
    goTo(app, "2026-12-27")
    await app.assumeBills()
    const other = { id: newId(), date: "2026-12-27", notFor: [idOf("Back to Ravi")] }
    await app.saveEntry(paid(3_000_00, other))
    expect(await balances(app)).toEqual([27_000_00, 3_000_00])
    await settle(app, paid(400_00, { date: "2026-12-27" }), "2026-12-26")
    expect(await balances(app)).toEqual([29_600_00, 400_00])
    expect(await planned(app)).toEqual([])
  })

  it("takes no payment once nothing is left of it", async () => {
    const app = await owed(-3_000_00, [payBack("Back to Ravi", 3_000_00)])
    await app.saveEntry(paid(3_000_00, { id: newId() }))
    const day = { itemId: back.id, date: "2027-01-05" } as const
    const words = "Nothing is open with them any more."
    expect(await refusal(app.settle({ ...day, result: "paid" }))).toBe(words)
    expect(await refusal(settle(app, paid(3_000_00), day.date))).toBe(words)
  })

  it("refuses an amount that nobody typed when less is open now", async () => {
    const app = await owed(-3_000_00, [back])
    await app.saveEntry(paid(1_000_00, { id: newId() }))
    const said = { itemId: back.id, date: back.startsOn, result: "paid", asExpected: true } as const
    expect(await refusal(app.settle({ ...said, entry: paid(3_000_00) }))).toBe(
      "Less is owed on it now. Look at the amount and save it again.",
    )
  })

  it("is what the form said it is, when it is added together with what was lent", async () => {
    const app = await owed(0, [])
    const entry = paid(800_00)
    const plan = payBack("Ravi pays back", 800_00, { accountId: ravi, toAccountId: bank })
    const form = { ...formOf(plan, "2027-01-05"), id: newId(), version: 0 }
    await app.saveItem({ ...form, entry })
    await app.saveEntry({ ...entry, version: 1, amount: 500_00 })
    expect(await planned(app)).toEqual([["Ravi pays back", 500_00]])
  })

  it("keeps what was planned when only its name or day changes, and not a new amount", async () => {
    const app = await owed(-3_000_00, [payBack("Back to Ravi", 3_000_00)])
    const part = paid(1_000_00)
    await app.saveEntry(part)
    const [row] = await app.rows("items")
    if (row === undefined) throw new Error("no such item")
    const form = { ...formOf(row, "2027-01-07"), amount: 2_000_00, name: "Ravi again" }
    await app.saveItem(form)
    expect(await planned(app)).toEqual([["Ravi again", 2_000_00]])
    await app.removeEntry({ id: part.id, version: 1 })
    expect(await planned(app)).toEqual([["Ravi again", 3_000_00]])
    const now = (await app.rows("items")).find(({ endsOn }) => endsOn === null)
    if (now === undefined) throw new Error("no such item")
    await app.saveItem({ ...formOf(now, "2027-01-07"), amount: 1_500_00 })
    expect(await planned(app)).toEqual([["Ravi again", 1_500_00]])
  })

  it("does not keep its account from being closed once nothing is left of it", async () => {
    const app = await owed(-3_000_00, [payBack("Back to Ravi", 3_000_00)])
    await app.saveEntry(paid(3_000_00))
    await app.saveEntry(paid(30_000_00, { id: newId(), toAccountId: idOf("Other bank") }))
    const { id, version, stops } = await app.account("Main bank")
    expect(stops.filter(({ kind }) => kind === "open-item")).toEqual([])
    await app.closeAccount({ id, version, insteadId: idOf("Other bank") })
    // What is borrowed later is not paid from an account that is closed.
    await app.saveEntry({
      ...paid(500_00, { id: newId() }),
      ...{ accountId: ravi, toAccountId: idOf("Other bank") },
    })
    expect(await planned(app)).toEqual([])
  })
})

it("something planned stays while an entry pays a part of it, also with Undo", async () => {
  const app = await inD1({
    accountTypes: startTypes,
    accounts: [accountRow("Main bank"), personRow("Ravi")],
    balanceChecks: [checkRow("Main bank", 33_000_00), checkRow("Ravi", -3_000_00)],
    categories: startCategories,
  })
  const [id, day] = [newId(), "2026-12-29" as const]
  const plan = itemRow("Back to Ravi", {
    ...({ entryKind: "move", label: "move", toAccountId: ravi, amount: 3_000_00 } as const),
    ...{ rule: { repeats: "once" }, startsOn: day, categoryId: null },
  })
  const added = await app.saveItem({ ...formOf(plan, day), id, version: 0 })
  const entry = { ...lent("2026-12-25"), amount: 1_000_00, categoryId: null }
  await app.settle({ itemId: id, date: day, result: "paid", entry })
  expect(await refusal(app.undo({ changeId: added.changeId ?? "" }))).not.toBe("stored")
  expect(await app.rows("items")).toHaveLength(1)
})

/* Ravi pays ₹1,000 back each month, and so could Meena. */
describe.each(moneyWorlds)("what a person pays each month, in %s", (_, open) => {
  const [bank, other, meena] = [idOf("Main bank"), idOf("Other bank"), idOf("Meena")]
  const monthly = itemRow("Ravi each month", {
    ...({ entryKind: "move", label: "move", accountId: ravi, toAccountId: bank } as const),
    ...({ startsOn: "2026-12-05", amount: 1_000_00 } as const),
  })
  const date = monthly.startsOn
  const back = (accountId: string) => ({
    ...{ ...lent("2026-12-25"), amount: 1_000_00, categoryId: null },
    ...{ id: idOf("came back"), accountId, toAccountId: bank },
  })
  const paidByRavi = async (item = monthly) => {
    const app = await open({
      accountTypes: startTypes,
      accounts: [
        accountRow("Main bank"),
        accountRow("Other bank", { position: 1 }),
        personRow("Ravi"),
        personRow("Meena"),
      ],
      balanceChecks: [
        ...[checkRow("Main bank", 33_000_00), checkRow("Other bank", 0)],
        ...[checkRow("Ravi", 3_000_00), checkRow("Meena", 3_000_00)],
      ],
      categories: startCategories,
      items: [item],
    })
    const entry = { ...back(item.accountId), toAccountId: item.toAccountId }
    await app.settle({ itemId: item.id, date, result: "paid", entry })
    return app
  }

  it("is not paid any more once it was somebody else who paid", async () => {
    const app = await paidByRavi()
    const [entry] = await app.rows("transactions")
    if (entry === undefined) throw new Error("nothing came")
    const draft = { ...draftOf(entry), accountId: meena }
    expect(letsGo(draft, await app.snapshot(), { isDeleted: false })?.name).toBe(monthly.name)
    const changed = { ...back(meena), version: 1 }
    expect(await refusal(app.saveEntry(changed))).toBe(
      "It paid Ravi each month. Say whether that has not gone out yet, or is skipped.",
    )
    await app.saveEntry({ ...changed, bill: "reopened" })
    expect(await app.rows("settlements")).toMatchObject([{ date, result: "reopened" }])
    expect(await app.rows("transactions")).toMatchObject([{ accountId: meena, itemId: null }])
  })

  it("cannot be paid by somebody else", async () => {
    const app = await paidByRavi()
    const [entry] = await app.rows("transactions")
    await app.removeEntry({ id: entry?.id ?? "", version: 1, bill: "reopened" })
    const about = { itemId: monthly.id, date, result: "paid" } as const
    const other = { ...back(meena), id: newId() }
    expect(await refusal(app.settle({ ...about, entry: other }))).toBe(
      "This entry comes from somebody else than what it pays.",
    )
    const opened = draftToSettle(monthly, { id: newId(), due: date, date, amount: 1_000_00 })
    const { match, answered } = askedOf({ ...opened, accountId: meena }, await app.snapshot())
    expect([match, answered]).toEqual([null, null])
  })

  it("goes on being paid when it leaves another account of yours", async () => {
    const app = await paidByRavi(
      itemRow("To Ravi each month", { ...monthly, accountId: bank, toAccountId: ravi }),
    )
    const [entry] = await app.rows("transactions")
    if (entry === undefined) throw new Error("nothing went")
    await app.saveEntry({ ...back(other), version: 1, toAccountId: ravi })
    expect(await app.rows("settlements")).toMatchObject([{ date, result: "paid" }])
  })
})
