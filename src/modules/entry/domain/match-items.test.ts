import { describe, expect, it } from "vitest"
import type { Entry } from "@/modules/money/domain"
import type { Item, ItemState, MoneySnapshot, Settlement } from "@/modules/timeline/domain"
import { bank, card, entry, loan, ravi, savings } from "../../../../tests/fixtures/money"
import {
  type Given,
  holds,
  item,
  once,
  open,
  salary,
  snapshot,
  today,
} from "../../../../tests/fixtures/timeline"
import { doubtsAbout, matchItems, matchesOf } from "./match-items"

const facts = (change: Given = {}): MoneySnapshot =>
  snapshot({
    accounts: [holds(bank, 38_400_00), holds(card, -3_000_00), holds(loan, -96_000_00)],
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
  const matches = (
    change: Partial<Entry>,
    items: readonly ItemState[] = open(rent),
    others: Given = {},
  ) => matchItems(expense(change), facts({ items, ...others }))

  it("offers the ₹22,000 house rent to a ₹300 bike rent switched off", () => {
    expect(matches({ amount: 300_00, note: "bike rent" })).toEqual([
      {
        ...{ id: "rent", item: rent, due: "2026-12-28", amount: 22_000_00 },
        ...{ replaces: [], asks: false, isAlike: false, isOn: false },
      },
    ])
  })

  it("offers it to ₹21,500 switched on", () => {
    expect(matches({ amount: 21_500_00 })).toMatchObject([{ id: "rent", asks: true, isOn: true }])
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
    expect(matches({}, items)).toMatchObject([{ due: "2026-08-05", replaces: [] }])
  })

  it("is offered once when an overdue date is the nearest", () => {
    const items = [settled(once("2026-12-22", { id: "old" }), "2026-12-22", null, "reopened")]
    expect(matches({}, items)).toHaveLength(1)
  })

  it("is not offered once it is paid or skipped", () => {
    expect(matches({}, [settled(rent, "2026-12-28", "by hand")])).toEqual([])
    expect(matches({}, [settled(rent, "2026-12-28", null, "skipped")])).toEqual([])
  })

  describe("that the app took as paid", () => {
    const guess = (itemId: string, date: Entry["date"], change: Partial<Entry> = {}) =>
      entry({ id: "guess", itemId, assumed: true, date, amount: 22_000_00, ...change })
    const found = (paid: Item, on: Entry["date"], change: Partial<Entry>) =>
      matches({ amount: 22_000_00, ...change }, [settled(paid, on, "guess")], {
        assumed: [guess(paid.id, on)],
      })
    const monthly = item({ id: "rent", startsOn: "2026-12-05" })

    it("gives way to the real payment", () => {
      const replaces = [guess("rent", "2026-12-05")]
      expect(found(monthly, "2026-12-05", { date: "2026-12-07" })).toMatchObject([
        { due: "2026-12-05", replaces, asks: true, isOn: true },
      ])
      // As with any other bill, a small amount settles nothing without a question.
      expect(found(monthly, "2026-12-05", { amount: 300_00, date: "2026-12-07" })).toMatchObject([
        { replaces, asks: false, isOn: false },
      ])
    })

    it.each<[string, Item, Entry["date"], number]>([
      ["half a month late", monthly, "2026-12-20", 1],
      ["later than that", monthly, "2026-12-21", 0],
      ["two months late when it comes once", once("2026-10-24", { id: "rent" }), today, 1],
      [
        "a week late when it comes weekly",
        item({ id: "rent", rule: { repeats: "week", every: 1 }, startsOn: "2026-12-05" }),
        "2026-12-12",
        1,
      ],
    ])("is found %s", (_, paid, date, times) => {
      expect(
        found(paid, paid.startsOn, { date }).filter(({ replaces }) => replaces.length > 0),
      ).toHaveLength(times)
    })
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
    expect(found.map(({ id }) => id)).toEqual(["internet", "sooner", "later", "far off"])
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

  it("to a loan is offered its payment, whoever pays", () => {
    const items = open(planned("loan", { label: "loan" }))
    const paid = move("loan", { accountId: "second", amount: 5_000_00 })
    expect(matchItems(paid, facts({ items }))).toMatchObject([{ asks: true, isOn: true }])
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

describe("an entry", () => {
  const rent = once("2026-12-28", { id: "rent" })
  const world = facts({ items: open(rent) })
  const typed = expense({ id: "typed", amount: 22_000_00 })
  const doubts = (after: Entry, before: Entry | null = null, notFor: string[] = []) =>
    doubtsAbout(after, { before, notFor }, world).map(({ id }) => id)

  it("is doubtful until somebody has said whether it is what it looks like", () => {
    expect(doubts(typed)).toEqual(["rent"])
    expect(doubts(typed, null, ["rent"])).toEqual([])
    expect(doubts({ ...typed, amount: 300_00 })).toEqual([])
  })

  it("is not asked about again when it is changed", () => {
    expect(doubts({ ...typed, note: "Rent of December" }, typed)).toEqual([])
    // Still there to be switched on.
    expect(matchesOf(typed, typed, world)).toMatchObject([{ id: "rent", asks: false, isOn: false }])
  })

  it("is asked about when only the change makes it look like something", () => {
    expect(doubts(typed, { ...typed, amount: 300_00 })).toEqual(["rent"])
    expect(doubts(typed, { ...typed, kind: "back" })).toEqual(["rent"])
  })

  it("that pays something already pays nothing else", () => {
    expect(doubts({ ...typed, itemId: "other" })).toEqual([])
  })

  it("that lies ahead pays nothing yet", () => {
    expect(doubts({ ...typed, date: "2026-12-26" })).toEqual([])
  })
})

describe("a payment of a loan that was cleared and borrowed from again", () => {
  const monthly = item({
    ...{ id: "pay", name: "Personal loan", entryKind: "move", toAccountId: "loan" },
    ...{ amount: 4_000_00, startsOn: "2026-09-22", rule: { repeats: "month", every: 1, day: 22 } },
  })
  const free = { ...loan, loan: { rateBps: null, paymentDay: 22, since: null, earlier: [] } }
  const move = (id: string, change: Partial<Entry>) => entry({ id, kind: "move", ...change })
  const cleared = move("cleared", { toAccountId: "loan", amount: 1_500_00, date: "2026-09-22" })
  const borrowed = move("borrowed", {
    ...{ accountId: "loan", toAccountId: "bank", amount: 10_000_00, date: "2026-12-06" },
  })
  const assumed = move("assumed", {
    ...{ toAccountId: "loan", amount: 4_000_00, date: "2026-12-22", itemId: "pay", assumed: true },
  })
  const paid = ["2026-09-22", "2026-12-22"] as const
  /** Its balance and its entries are what the facts hold of a loan. */
  const since = (entries: readonly Entry[], balance: number, owed = 1_500_00) =>
    facts({
      accounts: [holds(bank, 38_400_00), { ...holds(free, -owed, "2026-09-01"), balance, entries }],
      assumed: [assumed],
      items: [
        {
          item: monthly,
          settlements: paid.map((date) => ({
            ...{ itemId: "pay", date, result: "paid" },
            transactionId: date === "2026-12-22" ? "assumed" : "cleared",
          })),
        },
      ],
    })
  const typed = move("typed", { toAccountId: "loan", amount: 4_000_00, date: "2026-12-22" })

  it("takes the place of what was assumed, and is for no day on which nothing was owed", () => {
    const again = since([cleared, borrowed, assumed], -6_000_00)
    expect(matchItems(typed, again)).toMatchObject([{ due: "2026-12-22", isOn: true }])
  })

  it("can still be for a day that was missed while something was owed", () => {
    const owed = since([cleared, borrowed, assumed], -14_500_00, 10_000_00)
    expect(matchItems(typed, owed).map(({ due }) => due)).toEqual([
      "2026-12-22",
      "2026-11-22",
      "2026-10-22",
    ])
  })
})
