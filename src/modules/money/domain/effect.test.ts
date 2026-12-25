import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { effect } from "."

const move = (accountId: string, toAccountId: string, amount: number) =>
  effect({ kind: "move", accountId, toAccountId, amount })
const one = (kind: "out" | "in" | "back", accountId: string, amount: number) =>
  effect({ kind, accountId, toAccountId: null, amount })

describe("what an entry does", () => {
  // The rows of "Everything else is a use of these four" in the spec, with both sides of each.
  it.each([
    [
      "lunch paid by card: you owe more",
      one("out", "card", 240_00),
      [{ accountId: "card", amount: -240_00 }],
    ],
    [
      "card bill paid",
      move("bank", "card", 3_000_00),
      [
        { accountId: "bank", amount: -3_000_00 },
        { accountId: "card", amount: 3_000_00 },
      ],
    ],
    [
      "cash taken out",
      move("bank", "cash", 2_000_00),
      [
        { accountId: "bank", amount: -2_000_00 },
        { accountId: "cash", amount: 2_000_00 },
      ],
    ],
    [
      "money moved between banks",
      move("bank", "second", 500_00),
      [
        { accountId: "bank", amount: -500_00 },
        { accountId: "second", amount: 500_00 },
      ],
    ],
    [
      "money put into savings",
      move("bank", "savings", 5_000_00),
      [
        { accountId: "bank", amount: -5_000_00 },
        { accountId: "savings", amount: 5_000_00 },
      ],
    ],
    [
      "money taken back from savings",
      move("savings", "bank", 1_000_00),
      [
        { accountId: "savings", amount: -1_000_00 },
        { accountId: "bank", amount: 1_000_00 },
      ],
    ],
    [
      "a loan payment: you owe less",
      move("bank", "loan", 4_000_00),
      [
        { accountId: "bank", amount: -4_000_00 },
        { accountId: "loan", amount: 4_000_00 },
      ],
    ],
    [
      "a new loan paid to you: you owe more",
      move("loan", "bank", 1_00_000_00),
      [
        { accountId: "loan", amount: -1_00_000_00 },
        { accountId: "bank", amount: 1_00_000_00 },
      ],
    ],
    [
      "lent to a friend, or paid for them",
      move("bank", "ravi", 1_370_00),
      [
        { accountId: "bank", amount: -1_370_00 },
        { accountId: "ravi", amount: 1_370_00 },
      ],
    ],
    [
      "borrowed from a friend, or paid back by them",
      move("meena", "bank", 1_000_00),
      [
        { accountId: "meena", amount: -1_000_00 },
        { accountId: "bank", amount: 1_000_00 },
      ],
    ],
    [
      "they will not pay it back: no money of yours moves",
      one("out", "ravi", 800_00),
      [{ accountId: "ravi", amount: -800_00 }],
    ],
    [
      "you need not return it",
      one("in", "meena", 1_000_00),
      [{ accountId: "meena", amount: 1_000_00 }],
    ],
    [
      "a fee on a card: you owe more",
      one("out", "card", 99_00),
      [{ accountId: "card", amount: -99_00 }],
    ],
    ["salary", one("in", "bank", 80_000_00), [{ accountId: "bank", amount: 80_000_00 }]],
    [
      "a refund to the card: you owe less",
      one("back", "card", 500_00),
      [{ accountId: "card", amount: 500_00 }],
    ],
  ])("%s", (_name, effects, expected) => {
    expect(effects).toEqual(expected)
  })

  it("refuses a transfer to the same account", () => {
    expect(() => move("bank", "bank", 500_00)).toThrow("two different accounts")
  })

  it("refuses a transfer without a second account, and a second account on anything else", () => {
    expect(() => effect({ kind: "move", accountId: "bank", toAccountId: null, amount: 1 })).toThrow(
      "two different accounts",
    )
    expect(() =>
      effect({ kind: "out", accountId: "bank", toAccountId: "cash", amount: 1 }),
    ).toThrow("one account")
  })

  it.each([0, -100, 0.5, Number.NaN])("refuses an amount of %d", (amount) => {
    expect(() => one("out", "bank", amount)).toThrow("above zero")
  })

  it("adds up to zero for every transfer", async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 1_00_00_000_00 }), (amount) => {
        const effects = move("bank", "card", amount)
        expect(effects.reduce((sum, part) => sum + part.amount, 0)).toBe(0)
      }),
    )
  })
})
