import { beforeEach, describe, expect, it } from "vitest"
import { newId } from "../../src/shared/id"
import {
  accountRow,
  categoryOf,
  checkRow,
  idOf,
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
