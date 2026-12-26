import { describe, expect, it } from "vitest"
import type { Account } from "@/modules/money/domain"
import type { MoneySnapshot } from "@/modules/timeline/domain"
import { formatAmount } from "@/shared/money"
import { bank, card, cash, entry, loan, ravi, savings } from "../../../../tests/fixtures/money"
import { holds, snapshot, today } from "../../../../tests/fixtures/timeline"
import { type Draft, draftOf, effectText, emptyKeypad, pressKey, type SumKey } from "."

const write = (amount: number) => formatAmount(amount, { sign: "₹", grouping: "indian" })
const rupees = (amount: number) =>
  Array.from(String(amount)).reduce((keys, key) => pressKey(keys, key as SumKey), emptyKeypad)

const draft = (amount: number, change: Partial<Draft> = {}): Draft => ({
  id: "new",
  mode: "out",
  keypad: rupees(amount),
  filled: false,
  paysOff: null,
  note: "",
  noteChoseCategory: false,
  categoryId: "food",
  accountId: bank.id,
  accountChosen: false,
  toAccountId: null,
  payer: null,
  beforeCheck: false,
  toBeforeCheck: false,
  date: today,
  repeat: null,
  editing: null,
  ...change,
})
const move = (amount: number, from: Account, to: Account) =>
  draft(amount, { mode: "move", categoryId: null, accountId: from.id, toAccountId: to.id })

/** ₹20,000 to spend of which ₹10,000 is the cushion, unless told otherwise. */
const facts = (change: Partial<MoneySnapshot> = {}) =>
  snapshot({
    accounts: [
      holds(bank, 20_000_00),
      holds(cash, 500_00),
      holds(card, -3_000_00),
      holds(savings, 9_000_00),
      holds(loan, -50_000_00),
      holds(ravi, 0),
    ],
    ...change,
  })
const says = (one: Draft, from = facts()) => effectText(from, one, write)

describe("the effect of a new entry", () => {
  it("is nothing while something is missing", () => {
    expect(says(draft(0))).toBe("")
    expect(says(draft(570, { categoryId: null }))).toBe("")
    expect(says(draft(570, { accountId: null }))).toBe("")
  })

  it("is nothing for an account that the facts do not know yet", () => {
    expect(says(draft(570, { accountId: "just made" }))).toBe("")
  })

  it("is what is safe to spend afterwards", () => {
    // 20,500 less 3,000 on the card and the cushion of 10,000.
    expect(says(draft(637))).toBe("Safe to spend: ₹6,863.")
    expect(says(draft(637, { accountId: card.id }))).toBe("Safe to spend: ₹6,863.")
    expect(says(draft(637, { mode: "in" }))).toBe("Safe to spend: ₹8,137.")
    expect(says(draft(637, { mode: "back", accountId: card.id }))).toBe("Safe to spend: ₹8,137.")
  })

  it("says when nothing is safe any more, and stays at zero", () => {
    expect(says(draft(9000))).toBe("Safe to spend: ₹0.")
  })

  it("names an account that holds less than it is to pay", () => {
    const text = "Cash shows only ₹500. Safe to spend: ₹6,863."
    expect(says(draft(637, { accountId: cash.id }))).toBe(text)
  })

  it("does not compare it with what was there when the check came after it", () => {
    // It was in the figure of that check, and takes nothing from it any more.
    const early = draft(637, { accountId: cash.id, date: "2026-12-01" })
    expect(says(early)).toBe("Safe to spend stays the same.")
  })

  it("is nothing until it is known who pays it back", () => {
    expect(says(draft(637, { payer: { personId: null } }))).toBe("")
  })

  it("is the same when the money does not count, or was in a check already", () => {
    expect(says(draft(500, { accountId: savings.id }))).toBe("Safe to spend stays the same.")
    expect(says(draft(500, { date: "2026-12-01" }))).toBe("Safe to spend stays the same.")
  })
})

describe("the effect of a transfer", () => {
  it.each<[string, Draft, string]>([
    ["to a card", move(1000, bank, card), "Not new spending."],
    ["for cash", move(1000, bank, cash), "Not spending."],
    ["put aside", move(1000, bank, savings), "Still yours, not spent. Safe to spend: ₹6,500."],
    ["to a loan", move(1000, bank, loan), "₹49,000 left to pay. Safe to spend: ₹6,500."],
    ["to a friend", move(1370, bank, ravi), "Ravi will owe you ₹1,370. Safe to spend: ₹6,130."],
    ["from a friend", move(1370, ravi, bank), "You will owe Ravi ₹1,370. Safe to spend: ₹8,870."],
  ])("%s", (_, one, text) => {
    expect(says(one)).toBe(text)
  })

  it("settles with a friend", () => {
    const owes = facts({ accounts: [holds(bank, 20_000_00), holds(ravi, 1_370_00)] })
    expect(says(move(1370, ravi, bank), owes)).toBe(
      "This settles it with Ravi. Safe to spend: ₹11,370.",
    )
  })

  it("is said of an expense that somebody pays back", () => {
    const one = draft(1370, { accountId: card.id, payer: { personId: ravi.id } })
    expect(says(one)).toBe("Ravi will owe you ₹1,370. Safe to spend: ₹6,130.")
  })
})

describe("the effect of a change", () => {
  // The balance holds it already.
  const lunch = { ...entry({ id: "lunch", amount: 240_00, categoryId: "food", date: today }) }
  const old = { ...lunch, enteredAt: Date.UTC(2026, 11, 25, 9), version: 1 }

  it("is that of the change, and not of adding it again", () => {
    expect(says(draftOf(old))).toBe("Safe to spend stays the same.")
    expect(says({ ...draftOf(old), keypad: rupees(340) })).toBe("Safe to spend: ₹7,400.")
  })

  it("does not compare it with what the account holds after paying it", () => {
    const poor = facts({ accounts: [holds(cash, 100_00), holds(bank, 20_000_00)] })
    const paid = { ...draftOf({ ...old, accountId: cash.id }), keypad: rupees(241) }
    expect(says(paid, poor)).toBe("Safe to spend: ₹10,099.")
  })
})
