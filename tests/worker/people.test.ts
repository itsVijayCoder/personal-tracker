import { beforeEach, describe, expect, it } from "vitest"
import { askedOf, draftOf, draftToSettle, letsGo } from "../../src/modules/entry/domain"
import { safeToSpend } from "../../src/modules/timeline/domain"
import { newId } from "../../src/shared/id"
import {
  accountRow,
  categoryOf,
  checkRow,
  idOf,
  itemRow,
  personRow,
  startCategories,
  startTypes,
} from "../fixtures/lists"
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
    const facts = await app.snapshot()
    const opened = draftToSettle(monthly, { id: newId(), due: date, date, amount: 1_000_00 }, facts)
    const { match, answered } = askedOf({ ...opened, accountId: meena }, facts)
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
