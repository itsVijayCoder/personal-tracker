import { beforeAll, describe, expect, it } from "vitest"
import type { MoneyLists } from "@/modules/money/domain"
import {
  accountRow,
  cardRow,
  categoryOf,
  categoryRow,
  checkRow,
  idOf,
  personRow,
  startCategories,
  startTypes,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { entry } from "../../../../tests/fixtures/money"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { openMoney } from "../../../../tests/memory/money-app"
import {
  type Draft,
  type DraftAction,
  draftOf,
  missing,
  newDraft,
  payingAccounts,
  reduceDraft,
  toEntry,
} from "."

const today = "2026-12-25"
const [bank, card, loan, savings, ravi] = [
  "Main bank",
  "Everyday card",
  "Bike loan",
  "Savings",
  "Ravi",
].map(idOf) as [string, string, string, string, string]
const category = (name: string) => categoryOf(name).id
const lunch = categoryRow("Lunch", { parentId: category("Food") })

let lists: MoneyLists
beforeAll(async () => {
  const app = await openMoney({
    accountTypes: startTypes,
    accounts: [
      accountRow("Main bank"),
      cardRow("Everyday card", { position: 1 }),
      accountRow("Bike loan", { position: 2, typeId: typeOf("Loan").id }),
      accountRow("Savings", { position: 3, typeId: typeOf("Savings").id }),
      accountRow("Old bank", { position: 4, closedAt: 5 }),
      personRow("Ravi"),
    ],
    balanceChecks: ["Main bank", "Everyday card", "Bike loan", "Savings", "Old bank", "Ravi"].map(
      (name) => checkRow(name, 0),
    ),
    categories: [...startCategories, lunch, categoryRow("Pets", { hidden: true, position: 30 })],
    settings: [settingsRow({ payAccountId: card, incomeAccountId: bank })],
  })
  lists = await app.lists()
})

const start = (mode: Draft["mode"] = "out") => newDraft({ id: idOf("new"), mode, today }, lists)
/** Does one thing after the other. */
const after = (draft: Draft, ...actions: DraftAction[]) =>
  actions.reduce((now, action) => reduceDraft(now, action, lists), draft)
const type = (keys: string): DraftAction[] =>
  Array.from(keys, (key) => ({ do: "key", key }) as DraftAction)
const note = (text: string): DraftAction => ({ do: "note", note: text })
const pick = (name: string): DraftAction => ({ do: "category", categoryId: category(name) })
const kind = (mode: Draft["mode"]): DraftAction => ({ do: "mode", mode })
const pay = (accountId: string): DraftAction => ({ do: "account", accountId })

describe("a new entry", () => {
  it("is paid with the usual account, and income arrives where it usually does", () => {
    expect(start()).toMatchObject({ accountId: card, date: today, note: "", categoryId: null })
    expect(start("in")).toMatchObject({ accountId: bank })
    expect(start("back")).toMatchObject({ accountId: card })
    expect(start("move")).toMatchObject({ accountId: bank, toAccountId: null })
  })

  it("takes the first account that fits when none was chosen for it", () => {
    const none = { ...lists, payAccountId: null, incomeAccountId: null }
    expect(newDraft({ id: idOf("new"), mode: "in", today }, none).accountId).toBe(bank)
    const empty = { ...none, accounts: [] }
    expect(newDraft({ id: idOf("new"), mode: "out", today }, empty).accountId).toBeNull()
  })

  it("keeps the day it was started on, also when midnight passes", () => {
    const late = after(start(), ...type("570"), pick("Food"))
    expect(toEntry(late)).toMatchObject({ date: today })
  })
})

describe("changing the kind", () => {
  it("keeps amount, note and day, and drops a category of the other kind", () => {
    const spent = after(start(), ...type("570"), note("For Meena"), pick("Food"), {
      do: "date",
      date: "2026-12-20",
    })
    const earned = after(spent, kind("in"))
    expect(earned).toMatchObject({ note: "For Meena", date: "2026-12-20", categoryId: null })
    expect(earned.keypad).toEqual(spent.keypad)
  })

  it("keeps the category between an expense and a refund of it", () => {
    expect(after(start(), pick("Food"), kind("back"))).toMatchObject({
      categoryId: category("Food"),
    })
  })

  it("goes to the usual account of the kind, unless another one was chosen that fits", () => {
    expect(after(start(), kind("in")).accountId).toBe(bank)
    expect(after(start(), kind("in"), kind("out")).accountId).toBe(card)
    expect(after(start(), pay(savings), kind("in")).accountId).toBe(savings)
    // Income does not arrive on a card.
    expect(after(start(), pay(card), kind("in")).accountId).toBe(bank)
  })

  it("forgets who pays it back, and where a transfer went", () => {
    const owed = after(start(), { do: "payer", personId: ravi }, kind("in"))
    expect(owed.payer).toBeNull()
    const moved = after(start("move"), { do: "to", accountId: savings }, kind("out"))
    expect(moved.toAccountId).toBeNull()
  })

  it("reads the note again for the new kind", () => {
    const gift = after(start(), note("gift from Ravi"))
    expect(gift).toMatchObject({ categoryId: category("Shopping") })
    expect(after(gift, kind("in"))).toMatchObject({ categoryId: category("Gift") })
  })
})

describe("a word in the note", () => {
  it("picks a category while it is typed, and lets go of it again", () => {
    const typed = after(start(), note("lunch"))
    expect(typed).toMatchObject({ categoryId: category("Food"), noteChoseCategory: true })
    expect(after(typed, note("lunch bus"))).toMatchObject({ categoryId: category("Food") })
    expect(after(typed, note("l"))).toMatchObject({ categoryId: null, noteChoseCategory: false })
  })

  it("changes nothing once a person has picked one", () => {
    const picked = after(start(), pick("Travel"), note("lunch"))
    expect(picked).toMatchObject({ categoryId: category("Travel"), noteChoseCategory: false })
    // Also when they pick the one that the note had found.
    expect(after(start(), note("lunch"), pick("Food"), note(""))).toMatchObject({
      categoryId: category("Food"),
    })
  })

  it("never picks one that is hidden or gone", () => {
    const hidden = lists.categories.map((one) =>
      one.id === category("Food") ? { ...one, hidden: true } : one,
    )
    for (const categories of [hidden, hidden.filter((one) => !one.hidden)]) {
      const typed = reduceDraft(start(), note("lunch"), { ...lists, categories })
      expect(typed.categoryId).toBeNull()
    }
  })

  it("says nothing about a transfer", () => {
    expect(after(start("move"), note("lunch")).categoryId).toBeNull()
  })
})

describe("what is missing", () => {
  const ready = () => after(start(), ...type("570"), pick("Food"))

  it("is said one thing at a time, the amount first", () => {
    expect(missing(start(), lists)).toBe("Enter an amount")
    expect(missing(after(start(), ...type("570")), lists)).toBe("Pick a category")
    expect(missing(after(start(), pick("Food")), lists)).toBe("Enter an amount")
    expect(missing(ready(), lists)).toBeNull()
    const move = after(start("move"), ...type("570"))
    expect(missing(move, lists)).toBe("Choose where it goes")
    expect(missing(after(move, { do: "to", accountId: savings }), lists)).toBeNull()
  })

  it.each([
    ["0", "Enter an amount"],
    [".5", "Use ₹1 or more"],
    ["99999999", "Use ₹1,00,00,000 or less"],
    ["5÷0", "It cannot divide by zero"],
    ["5-9", "This is less than zero"],
  ])("for %s says %s", (keys, said) => {
    expect(missing(after(start(), ...type(keys), pick("Food")), lists)).toBe(said)
  })

  it("is an account when there is none, or it was closed meanwhile", () => {
    expect(missing(ready(), { ...lists, accounts: [] })).toBe("Choose an account")
    const closed = lists.accounts.map((one) => ({ ...one, closed: true }))
    expect(missing(ready(), { ...lists, accounts: closed })).toBe("Choose an account")
  })

  it("is a category when it was hidden or removed meanwhile", () => {
    const hidden = lists.categories.map((one) =>
      one.id === category("Food") ? { ...one, hidden: true } : one,
    )
    expect(missing(ready(), { ...lists, categories: hidden })).toBe("Pick a category")
    const inside = after(start(), ...type("570"), { do: "category", categoryId: lunch.id })
    expect(missing(inside, { ...lists, categories: hidden })).toBe("Pick a category")
    expect(missing(ready(), { ...lists, categories: [] })).toBe("Pick a category")
  })
})

describe("the accounts to choose from", () => {
  const names = (mode: Draft["mode"]) => payingAccounts(lists, start(mode)).map(({ name }) => name)

  it("are no loans, no closed ones, no people, and for income no cards", () => {
    expect(names("out")).toEqual(["Main bank", "Everyday card", "Savings"])
    expect(names("back")).toEqual(["Main bank", "Everyday card", "Savings"])
    expect(names("in")).toEqual(["Main bank", "Savings"])
  })

  it("hold the closed one that an old entry has already", () => {
    const old = entry({ accountId: idOf("Old bank"), categoryId: category("Food") })
    const draft = draftOf({ ...old, id: idOf("old"), version: 3 })
    expect(payingAccounts(lists, draft).map(({ name }) => name)).toContain("Old bank")
  })
})

describe("what is saved", () => {
  it("is the sum, the note and what was chosen", () => {
    const draft = after(start(), ...type("450+120"), note("Lunch"), pay(bank))
    expect(toEntry(draft)).toEqual({
      id: idOf("new"),
      version: 0,
      kind: "out",
      accountId: bank,
      toAccountId: null,
      amount: 570_00,
      date: today,
      note: "Lunch",
      categoryId: category("Food"),
    })
  })

  it("is a transfer to a person who will pay it back, with the category kept", () => {
    const draft = after(start(), ...type("570"), pick("Food"), { do: "payer", personId: ravi })
    expect(toEntry(draft)).toMatchObject({
      kind: "move",
      accountId: card,
      toAccountId: ravi,
      categoryId: category("Food"),
    })
  })

  it("has no category for a transfer", () => {
    const draft = after(start("move"), ...type("5"), { do: "to", accountId: loan })
    expect(toEntry(draft)).toMatchObject({ kind: "move", toAccountId: loan, categoryId: null })
  })
})

describe("save and next", () => {
  it("keeps kind, account and day, and clears the rest", () => {
    const first = after(start("in"), ...type("570"), note("Salary"), pay(savings), {
      do: "date",
      date: "2026-12-20",
    })
    const next = after(first, { do: "next", id: idOf("next") })
    expect(next).toEqual({
      ...start("in"),
      id: idOf("next"),
      accountId: savings,
      accountChosen: true,
      date: "2026-12-20",
    })
  })
})

describe("an entry that is changed", () => {
  const seen = (change: Parameters<typeof entry>[0]) =>
    draftOf({ ...entry({ id: idOf("old"), accountId: bank, ...change }), version: 3 })

  it("opens as it is, and saves the same when nothing was touched", () => {
    const draft = seen({ amount: 570_50, note: "Lunch", categoryId: lunch.id })
    expect(draft).toMatchObject({ mode: "out", keypad: { written: "570.50" }, note: "Lunch" })
    expect(toEntry(draft)).toEqual({
      id: idOf("old"),
      version: 3,
      kind: "out",
      accountId: bank,
      toAccountId: null,
      amount: 570_50,
      date: "2026-12-21",
      note: "Lunch",
      categoryId: lunch.id,
    })
  })

  it("keeps its category when only the note changes", () => {
    const draft = after(seen({ categoryId: category("Travel") }), note("lunch"))
    expect(draft.categoryId).toBe(category("Travel"))
  })

  it("keeps a hidden category and a closed account, which nothing is wrong with", () => {
    const draft = seen({ categoryId: idOf("Pets"), accountId: idOf("Old bank") })
    expect(missing(draft, lists)).toBeNull()
    expect(missing(after(draft, pick("Food")), lists)).toBeNull()
  })

  it("is an expense again when somebody pays it back", () => {
    const owed = { kind: "move", toAccountId: ravi, categoryId: category("Food") } as const
    expect(seen(owed)).toMatchObject({ mode: "out", payer: { personId: ravi }, toAccountId: null })
    expect(toEntry(seen(owed))).toMatchObject(owed)
    expect(seen({ kind: "move", toAccountId: ravi })).toMatchObject({ mode: "move", payer: null })
  })
})
