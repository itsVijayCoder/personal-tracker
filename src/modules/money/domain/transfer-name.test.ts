import { describe, expect, it } from "vitest"
import {
  bank,
  card,
  cash,
  deposit,
  loan,
  meena,
  ravi,
  savings,
  secondBank,
  secondCard,
  secondLoan,
} from "../../../../tests/fixtures/money"
import { transferName } from "."

describe("the name of a transfer", () => {
  it.each([
    // The three that the spec shows.
    [bank, card, "Everyday card bill paid"],
    [bank, cash, "Cash withdrawn"],
    [bank, ravi, "Lent to Ravi"],

    [bank, secondBank, "To Second bank"],
    [cash, bank, "To Main bank"],
    [bank, savings, "To Savings"],
    [bank, loan, "Personal loan payment"],

    [savings, bank, "From Savings"],
    [savings, cash, "From Savings"],
    [savings, deposit, "From Savings"],
    [savings, card, "Everyday card bill paid"],
    [savings, loan, "Personal loan payment"],
    [savings, ravi, "Lent to Ravi"],

    [card, bank, "From Everyday card"],
    [card, savings, "From Everyday card"],
    [card, secondCard, "Online card bill paid"],
    [card, loan, "Personal loan payment"],
    [card, ravi, "Lent to Ravi"],

    // A new loan, and "Move to a loan" on a card.
    [loan, bank, "From Personal loan"],
    [loan, savings, "From Personal loan"],
    [loan, card, "Everyday card bill paid"],
    [loan, secondLoan, "Old card balance payment"],
    [loan, ravi, "Lent to Ravi"],

    // Two sides cannot say whether somebody lends or pays back, so the name does not either.
    [ravi, bank, "From Ravi"],
    [ravi, savings, "From Ravi"],
    [ravi, card, "From Ravi"],
    [ravi, loan, "From Ravi"],
    [ravi, meena, "Lent to Meena"],
  ])("from $name to $name", (from, to, name) => {
    expect(transferName(from, to)).toBe(name)
  })

  it("follows a new name", () => {
    expect(transferName(bank, { ...card, name: "Travel card" })).toBe("Travel card bill paid")
  })
})
