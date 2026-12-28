import { describe, expect, it } from "vitest"
import { bank, card } from "../../../../tests/fixtures/money"
import { formatAmount, type Paise } from "@/shared/money"
import { type AccountUses, type Obstacle, obstacleText, whatStopsClosing } from "./closing"

const free: AccountUses = {
  balance: 0,
  used: true,
  isUsual: false,
  isForIncome: false,
  anotherToSpend: true,
  pays: [],
  openItems: [],
}
const write = (amount: Paise) => formatAmount(amount, { sign: "₹", grouping: "indian" })
const stops = (change: Partial<AccountUses>, account = bank) =>
  whatStopsClosing(account, { ...free, ...change })

describe("what stops closing an account", () => {
  it("is nothing for one at zero that nothing rests on", () => {
    expect(stops({})).toEqual([])
  })

  it.each<[Partial<AccountUses>, Obstacle, string]>([
    [
      { balance: 1_801_00 },
      { kind: "not-zero", amount: 1_801_00, owes: false },
      "It still shows ₹1,801. Move that first, or check the amount to set it to zero.",
    ],
    [
      { balance: -480_00 },
      { kind: "not-zero", amount: -480_00, owes: false },
      "It still shows −₹480. Move that first, or check the amount to set it to zero.",
    ],
    [
      { pays: [{ id: "card", name: "Everyday card" }] },
      { kind: "pays", accountId: "card", accountName: "Everyday card" },
      "It pays Everyday card. Let another account pay that first.",
    ],
    [
      { openItems: ["Rent"] },
      { kind: "open-item", name: "Rent" },
      "Rent still uses it. Change or end that first.",
    ],
    [
      { anotherToSpend: false },
      { kind: "last-spendable" },
      "It is the only account you can spend from. Add another one first.",
    ],
    [
      { isUsual: true },
      { kind: "usual-account" },
      "You usually pay with it. Choose another one for that.",
    ],
    [
      { isForIncome: true },
      { kind: "income-account" },
      "Your income arrives in it. Choose another one for that.",
    ],
  ])("%j is an obstacle with its sentence", (uses, obstacle, sentence) => {
    expect(stops(uses)).toEqual([obstacle])
    expect(obstacleText(obstacle, write)).toBe(sentence)
  })

  it("says of a card what is owed on it, and not that it is below zero", () => {
    const [obstacle] = stops({ balance: -1_801_00 }, card)
    expect(obstacle && obstacleText(obstacle, write)).toBe(
      "It still shows ₹1,801 owed. Move that first, or check the amount to set it to zero.",
    )
  })

  it("are all of them at once, each card that it pays on its own", () => {
    const pays = ["Everyday card", "Online card"].map((name) => ({ id: name, name }))
    const kinds = stops({ balance: 5, pays, openItems: ["Rent"], isUsual: true, isForIncome: true })
    expect(kinds.map(({ kind }) => kind)).toEqual([
      "not-zero",
      "pays",
      "pays",
      "open-item",
      "usual-account",
      "income-account",
    ])
  })

  it("does not ask to choose another one while there is none", () => {
    expect(stops({ anotherToSpend: false, isUsual: true, isForIncome: true })).toEqual([
      { kind: "last-spendable" },
    ])
  })

  it("lets go of the only card, as nothing is spent from it that you have", () => {
    expect(stops({ anotherToSpend: false }, card)).toEqual([])
  })

  it("lets an amount go with an account that was never used", () => {
    expect(stops({ used: false, balance: 5_000_00 })).toEqual([])
  })
})
