import { describe, expect, it } from "vitest"
import type { Account, Entry, MoneyLists } from "@/modules/money/domain"
import { formatAmount } from "@/shared/money"
import { bank, card, cash, entry, loan, ravi, savings } from "../../../../tests/fixtures/money"
import { type Given, holds, item, snapshot, today } from "../../../../tests/fixtures/timeline"
import type { Settlement } from "@/modules/timeline/domain"
import { type Draft, draftOf, effectText, emptyKeypad, pressKey, type SumKey } from "."

const say = {
  amount: (amount: number) => formatAmount(amount, { sign: "₹", grouping: "indian" }),
  day: (date: string) => `the ${date.slice(8)}.${date.slice(5, 7)}`,
}
const lists = {
  ...{ accounts: [], people: [], types: [], words: [] },
  categories: [{ id: "food", name: "Food", parentId: null, icon: "food", kind: "out" }],
} as unknown as MoneyLists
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
  goalId: null,
  goalChosen: false,
  payer: null,
  beforeCheck: false,
  toBeforeCheck: false,
  date: today,
  repeat: null,
  backOn: null,
  pays: null,
  notFor: [],
  openedFor: null,
  bills: {},
  isTrial: false,
  cancelUrl: "",
  editing: null,
  ...change,
})
const move = (amount: number, from: Account, to: Account) =>
  draft(amount, { mode: "move", categoryId: null, accountId: from.id, toAccountId: to.id })

/** ₹20,000 to spend of which ₹10,000 is the cushion, unless told otherwise. */
const facts = (change: Given = {}) =>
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
const says = (one: Draft, from = facts()) => effectText(from, one, lists, say)

describe("the effect of a new entry", () => {
  it("is nothing while something is missing", () => {
    expect(says(draft(0))).toBe("")
    expect(says(draft(570, { categoryId: null }))).toBe("")
    expect(says(draft(570, { accountId: null }))).toBe("")
  })

  it("is nothing for a plan between two loans, which cannot be saved", () => {
    const other = { ...loan, id: "other-loan" }
    const from = facts({ accounts: [holds(loan, -5_000_00), holds(other, -5_000_00)] })
    const both = { ...lists, accounts: [loan, other] } as unknown as MoneyLists
    const said = (change: Partial<Draft>) =>
      effectText(from, { ...move(500, loan, other), ...change }, both, say)
    expect(said({ date: "2027-01-05" })).toBe("")
    expect(said({ repeat: { unit: "month", every: 1 } })).toBe("")
    expect(said({})).not.toBe("")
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

describe("the effect on a loan that was closed", () => {
  const closed = { ...lists, accounts: [{ ...loan, closed: true }] } as unknown as MoneyLists
  const paid = {
    ...entry({ kind: "move", toAccountId: loan.id, amount: 500_00, date: today }),
    version: 1,
  }
  const cleared = facts({
    accounts: [
      holds(bank, 20_000_00),
      { ...holds(loan, -500_00, "2026-12-20"), balance: 0, entries: [paid] },
    ],
  })
  const change = (amount: number) =>
    effectText(cleared, { ...draftOf(paid), keypad: rupees(amount) }, closed, say)

  it("names no figure when the loan is open again, as its payment comes back too", () => {
    expect(change(400)).toBe(
      "₹100 left to pay. Personal loan is open again. Safe to spend depends on its next payment.",
    )
  })

  it("is like any other while nothing is owed on it", () => {
    expect(change(500)).not.toContain("open again")
  })
})

describe("the effect on a loan whose payment was stopped", () => {
  const payment = { amount: 500_00, paidFromId: bank.id, stopped: true }
  const open = {
    ...lists,
    accounts: [{ ...loan, closed: false, payment }],
  } as unknown as MoneyLists
  const paid = {
    ...entry({ kind: "move", toAccountId: loan.id, amount: 500_00, date: today }),
    version: 1,
  }
  const given = { ...paid, id: "given", accountId: loan.id, toAccountId: bank.id, amount: 200_00 }
  const owing = (balance: number, entries: readonly Entry[]) =>
    facts({
      accounts: [
        holds(bank, 20_000_00),
        { ...holds(loan, -500_00, "2026-12-20"), balance, entries },
      ],
    })

  it("names no figure when it owes more after all, as its payment goes on", () => {
    const less = { ...draftOf(paid), keypad: rupees(400) }
    expect(effectText(owing(0, [paid]), less, open, say)).toBe(
      "₹100 left to pay. Personal loan is paid again. Safe to spend depends on its next payment.",
    )
  })

  it("is the same when the real payment is less than what was taken as paid", () => {
    const assumed = { ...paid, id: "assumed", itemId: "pays", assumed: true }
    const settlement: Settlement = {
      ...{ itemId: "pays", date: today, result: "paid" as const, transactionId: assumed.id },
    }
    const stopped = item({
      ...{ id: "pays", entryKind: "move", toAccountId: loan.id, amount: 500_00 },
      ...{ rule: { repeats: "month", every: 1, day: 25 }, startsOn: today, endsOn: today },
    })
    const from = {
      ...owing(0, [assumed]),
      ...{ assumed: [assumed], items: [{ item: stopped, settlements: [settlement], ended: true }] },
    }
    const less = { ...move(400, bank, loan), pays: "pays" }
    expect(effectText(from, less, open, say)).toContain("Personal loan is paid again.")
  })

  it("is like any other when it gives more, or owes no more than before", () => {
    const more = effectText(owing(0, [paid]), move(100, loan, bank), open, say)
    expect(more).toContain("Safe to spend: ")
    const noted = { ...draftOf(given), note: "For the roof" }
    const same = effectText(owing(-200_00, [paid, given]), noted, open, say)
    expect(same).not.toContain("paid again")
  })
})

describe("the effect of something planned", () => {
  const monthly = { unit: "month", every: 1 } as const

  it("takes from what is safe to spend, and from no balance", () => {
    // Everything within the next thirty days counts, as there is no payday.
    expect(says(draft(637, { date: "2027-01-03" }))).toBe(
      "On your horizon for the 03.01. Safe to spend: ₹6,863.",
    )
    expect(says(draft(637, { date: "2027-06-03" }))).toBe(
      "On your horizon for the 03.06. Safe to spend stays the same.",
    )
    // The cash is not touched, so nobody has to be told how little it is.
    expect(says(draft(637, { date: "2027-01-03", accountId: cash.id }))).not.toContain("shows only")
  })

  it("says when it comes again", () => {
    // Once now, and once more on 25 January, which is after these thirty days.
    expect(says(draft(637, { repeat: monthly }))).toBe(
      "Safe to spend: ₹6,863. Repeats every month, next on the 25.01.",
    )
    // The second week counts already.
    expect(says(draft(100, { repeat: { unit: "week", every: 2 } }))).toBe(
      "Safe to spend: ₹7,200. Repeats every 2 weeks, next on the 08.01.",
    )
    expect(says(draft(637, { repeat: monthly, date: "2027-01-03" }))).toBe(
      "Every month from the 03.01. Safe to spend: ₹6,863.",
    )
  })

  it("says until when a trial is free", () => {
    const trial = { repeat: monthly, isTrial: true, date: "2027-01-03", categoryId: "tv" } as const
    const tv = {
      id: "tv",
      name: "TV",
      parentId: null,
      icon: "subscription",
      starter: "subscriptions",
      kind: "out",
    }
    const known = { ...lists, categories: [tv] } as unknown as MoneyLists
    expect(effectText(facts(), draft(637, trial), known, say)).toBe(
      "Free until the 03.01, then every month. Safe to spend: ₹6,863.",
    )
  })

  it("is nothing for what cannot be planned", () => {
    expect(says(draft(637, { mode: "back", date: "2027-01-03" }))).toBe("")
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
