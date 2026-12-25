import { describe, expect, it } from "vitest"
import type { Entry } from "@/modules/money/domain"
import type { Item, ItemState, Settlement } from "@/modules/timeline/domain"
import { bank, card, entry, loan, ravi, savings } from "../../../../tests/fixtures/money"
import { bill, holds, item, once, open, salary, today } from "../../../../tests/fixtures/timeline"
import { type MatchFacts, matchItems } from "./match-items"

const facts = (change: Partial<MatchFacts> = {}): MatchFacts => ({
  today,
  accounts: [holds(bank, 38_400_00), holds(card, -3_000_00), holds(loan, -96_000_00)],
  items: [],
  bills: [],
  assumed: [],
  ...change,
})
const expense = (change: Partial<Entry> = {}) => entry({ date: today, note: "rent", ...change })
const income = (change: Partial<Entry> = {}) =>
  entry({ kind: "in", date: today, note: "Salary", amount: 80_000_00, ...change })

const settled = (
  item: Item,
  date: Settlement["date"],
  transactionId: string | null,
  result: Settlement["result"] = "paid",
): ItemState => ({ item, settlements: [{ itemId: item.id, date, result, transactionId }] })

describe("a bill or subscription", () => {
  const rent = once("2026-12-28", { id: "rent", name: "House rent" })
  const matches = (change: Partial<Entry>, items: readonly ItemState[] = open(rent)) =>
    matchItems(expense(change), facts({ items }))

  it("offers the ₹22,000 house rent to a ₹300 bike rent switched off", () => {
    expect(matches({ amount: 300_00, note: "bike rent" })).toEqual([
      { of: "item", item: rent, due: "2026-12-28", amount: 22_000_00, replaces: null, isOn: false },
    ])
  })

  it("offers it to ₹21,500 switched on", () => {
    expect(matches({ amount: 21_500_00 })).toMatchObject([{ item: { id: "rent" }, isOn: true }])
  })

  it.each([
    [18_333_33, false],
    [18_333_34, true],
    [26_400_00, true],
    [26_400_01, false],
  ])("is on when neither amount is more than a fifth above the other: %i", (amount, isOn) => {
    expect(matches({ amount })).toMatchObject([{ isOn }])
  })

  it.each([
    ["2026-12-18", 0],
    ["2026-12-20", 0],
    ["2026-12-21", 1],
    ["2027-01-04", 1],
    ["2027-01-05", 0],
  ] as const)("on %s finds what is due within seven days, not eight", (date, found) => {
    expect(matches({ date, amount: 22_000_00 })).toHaveLength(found)
  })

  it("is found by its category too, and by neither a word that says nothing nor another one", () => {
    const power = once("2026-12-26", { id: "power", name: "Electricity bill", categoryId: "bills" })
    const found = (change: Partial<Entry>) => matches(change, open(power)).length
    expect(found({ note: "", categoryId: "bills" })).toBe(1)
    expect(found({ note: "electricity", categoryId: null })).toBe(1)
    expect(found({ note: "Water bill", categoryId: null })).toBe(0)
    expect(found({ note: "", categoryId: "home" })).toBe(0)
    expect(found({ note: "", categoryId: null })).toBe(0)
  })

  it("is always offered when it is overdue, however late", () => {
    const old = once("2026-08-05", { id: "old" })
    const items = [settled(old, "2026-08-05", null, "reopened")]
    expect(matches({}, items)).toMatchObject([{ due: "2026-08-05", replaces: null }])
  })

  it("is offered once when an overdue date is the nearest", () => {
    const items = [settled(once("2026-12-22", { id: "old" }), "2026-12-22", null, "reopened")]
    expect(matches({}, items)).toHaveLength(1)
  })

  it("is not offered once it is paid or skipped", () => {
    expect(matches({}, [settled(rent, "2026-12-28", "by hand")])).toEqual([])
    expect(matches({}, [settled(rent, "2026-12-28", null, "skipped")])).toEqual([])
  })

  it("is offered in place of a payment that the app assumed", () => {
    const assumed = [entry({ id: "guess", itemId: "rent", assumed: true, date: "2026-12-22" })]
    const paid = once("2026-12-22", { id: "rent" })
    const found = (change: Partial<Entry>) => {
      const items = [settled(paid, "2026-12-22", "guess")]
      return matchItems(expense(change), facts({ items, assumed }))
    }
    expect(found({ amount: 22_000_00 })).toMatchObject([
      { due: "2026-12-22", replaces: "guess", isOn: true },
    ])
    // It is not overdue, so it is not found for ever.
    expect(found({ date: "2026-12-30" })).toEqual([])
  })

  it("is offered with its nearest date", () => {
    const weekly = item({
      id: "maid",
      name: "Maid",
      rule: { repeats: "week", every: 1 },
      startsOn: "2026-12-26",
    })
    const due = (date: Entry["date"]) =>
      matches({ note: "maid", date }, open(weekly)).map((match) => match.due)
    expect(due("2026-12-26")).toEqual(["2026-12-26"])
    expect(due("2026-12-31")).toEqual(["2027-01-02"])
  })

  it("is offered with an overdue date too, behind a nearer one", () => {
    const rent = item({ startsOn: "2026-11-28", rule: { repeats: "month", every: 1, day: 28 } })
    const items = [settled(rent, "2026-11-28", null, "reopened")]
    // One entry pays one date, so only the first is on.
    expect(matches({ amount: 22_000_00 }, items)).toMatchObject([
      { due: "2026-12-28", isOn: true },
      { due: "2026-11-28", isOn: false },
    ])
  })

  it("comes first when it is on, then when a word is shared, then when it is nearest", () => {
    const like = (id: string, change: Partial<Item>) =>
      once("2026-12-26", { id, categoryId: "bills", name: id, amount: 1_000_00, ...change })
    const items = open(
      like("far off", { amount: 9_000_00, name: "Internet" }),
      like("later", { startsOn: "2026-12-28" }),
      like("sooner", {}),
      like("internet", { startsOn: "2026-12-30" }),
    )
    const draft = expense({ note: "internet", categoryId: "bills", amount: 1_000_00 })
    const found = matchItems(draft, facts({ items }))
    expect(found.map((match) => match.of === "item" && match.item.id)).toEqual([
      "internet",
      "sooner",
      "later",
      "far off",
    ])
  })

  it("is not offered to income or to a refund", () => {
    expect(matches({ kind: "in" })).toEqual([])
    expect(matches({ kind: "back" })).toEqual([])
  })
})

describe("the main income", () => {
  const due = (date: Entry["date"], change: Partial<Item> = {}, note = "Salary") =>
    matchItems(income({ date, note }), facts({ items: open(salary(change)) })).map(
      (match) => match.due,
    )

  it("is matched up to half a period away, with its nearest date", () => {
    expect(due("2026-12-16")).toEqual(["2026-12-31"])
    expect(due("2026-12-15")).toEqual([])
    expect(due("2027-01-15")).toEqual(["2026-12-31"])
    expect(due("2027-01-17")).toEqual(["2027-01-31"])
  })

  it("is matched only within a week when it is not the main one", () => {
    expect(due("2026-12-23", { isMainIncome: false })).toEqual([])
    expect(due("2026-12-24", { isMainIncome: false })).toEqual(["2026-12-31"])
  })

  it("is matched within three days when it comes weekly", () => {
    const weekly = { rule: { repeats: "week", every: 1 }, startsOn: "2026-12-26" } as const
    expect(due("2026-12-22", weekly)).toEqual([])
    expect(due("2026-12-23", weekly)).toEqual(["2026-12-26"])
  })

  it("is matched within a week when it comes once", () => {
    expect(due("2026-12-24", { rule: { repeats: "once" } })).toEqual(["2026-12-31"])
  })

  it("does not take every income for the salary", () => {
    expect(due("2026-12-31", {}, "Sold the old bike")).toEqual([])
  })
})

describe("a transfer", () => {
  const move = (toAccountId: string, change: Partial<Entry> = {}) =>
    entry({ kind: "move", date: today, toAccountId, amount: 3_000_00, ...change })
  const planned = (toAccountId: string, change: Partial<Item> = {}) =>
    once("2026-12-28", {
      entryKind: "move",
      label: "move",
      toAccountId,
      amount: 5_000_00,
      ...change,
    })

  it("to a card is offered its open bill, with what is left of it", () => {
    const bills = [bill({ dueDate: "2027-01-01", paid: 500_00 })]
    const accounts = [holds(card, -2_500_00)]
    expect(matchItems(move("card"), facts({ bills, accounts }))).toEqual([
      {
        of: "card-bill",
        cardId: "card",
        due: "2027-01-01",
        amount: 2_500_00,
        replaces: null,
        isOn: true,
      },
    ])
    expect(matchItems(move("card", { amount: 1_000_00 }), facts({ bills }))).toMatchObject([
      { isOn: false },
    ])
  })

  it("to a card is not offered a bill that is far off, or that of another card", () => {
    expect(matchItems(move("card"), facts({ bills: [bill()] }))).toEqual([])
    const bills = [bill({ accountId: "second-card", dueDate: today })]
    expect(matchItems(move("card"), facts({ bills }))).toEqual([])
  })

  it("to a card is always offered an overdue bill", () => {
    const bills = [bill({ dueDate: "2026-12-08" })]
    expect(matchItems(move("card"), facts({ bills }))).toMatchObject([{ due: "2026-12-08" }])
  })

  it("to a card is offered the payment that the app assumed", () => {
    const assumed = [
      move("card", { id: "guess", date: "2026-12-20", assumed: true }),
      move("card", { id: "old", date: "2026-11-20", assumed: true }),
      move("loan", { id: "other", date: "2026-12-20", assumed: true }),
      // It settled a planned transfer, which is offered itself.
      move("card", { id: "planned", date: "2026-12-24", assumed: true, itemId: "plan" }),
    ]
    expect(matchItems(move("card"), facts({ assumed }))).toEqual([
      {
        of: "card-bill",
        cardId: "card",
        due: "2026-12-20",
        amount: 3_000_00,
        replaces: "guess",
        isOn: true,
      },
    ])
  })

  it("to a loan is offered its payment, whoever pays", () => {
    const items = open(planned("loan", { label: "loan" }))
    const paid = move("loan", { accountId: "second", amount: 5_000_00 })
    expect(matchItems(paid, facts({ items }))).toMatchObject([{ of: "item", isOn: true }])
  })

  it("anywhere else is offered only what goes the same way", () => {
    const accounts = [holds(bank, 0), holds(savings, 0), holds(ravi, 0)]
    const items = open(planned("savings"), planned("bank", { id: "back", accountId: "ravi" }))
    const found = (accountId: string, toAccountId: string) =>
      matchItems(move(toAccountId, { accountId }), facts({ items, accounts })).length
    expect(found("bank", "savings")).toBe(1)
    expect(found("ravi", "bank")).toBe(1)
    expect(found("ravi", "savings")).toBe(0)
    expect(found("meena", "bank")).toBe(0)
  })

  it("is never offered a bill that only shares a word", () => {
    const items = open(once(today, { name: "Rent" }))
    expect(matchItems(move("savings", { note: "rent" }), facts({ items }))).toEqual([])
  })
})
