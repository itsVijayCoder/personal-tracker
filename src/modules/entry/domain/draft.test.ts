import { beforeAll, describe, expect, it } from "vitest"
import type { MoneyLists, OftenBought } from "@/modules/money/domain"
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
import { card as theCard, entry } from "../../../../tests/fixtures/money"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { bill, holds, snapshot } from "../../../../tests/fixtures/timeline"
import { openMoney } from "../../../../tests/memory/money-app"
import {
  type Draft,
  type DraftAction,
  draftOf,
  isWritten,
  missing,
  newDraft,
  choicesFor,
  reduceDraft,
  type Shortcut,
  shortcutsIn,
  toEntry,
  withDebt,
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
const to = (accountId: string | null): DraftAction => ({ do: "to", accountId })
const paidBackBy = (personId: string | null): DraftAction => ({ do: "payer", payer: { personId } })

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
    const owed = after(start(), paidBackBy(ravi), kind("in"))
    expect(owed.payer).toBeNull()
    const moved = after(start("move"), to(savings), kind("out"))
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
    expect(missing(start(), lists, today)).toBe("Enter an amount")
    expect(missing(after(start(), ...type("570")), lists, today)).toBe("Pick a category")
    expect(missing(after(start(), pick("Food")), lists, today)).toBe("Enter an amount")
    expect(missing(ready(), lists, today)).toBeNull()
    const move = after(start("move"), ...type("570"))
    expect(missing(move, lists, today)).toBe("Choose where it goes")
    expect(missing(after(move, to(savings)), lists, today)).toBeNull()
  })

  it.each([
    ["0", "Enter an amount"],
    [".5", "Use ₹1 or more"],
    ["99999999", "Use ₹1,00,00,000 or less"],
    ["5÷0", "It cannot divide by zero"],
    ["5-9", "This is less than zero"],
  ])("for %s says %s", (keys, said) => {
    expect(missing(after(start(), ...type(keys), pick("Food")), lists, today)).toBe(said)
  })

  it("is an account when there is none, or it was closed meanwhile", () => {
    expect(missing(ready(), { ...lists, accounts: [] }, today)).toBe("Choose an account")
    const closed = lists.accounts.map((one) => ({ ...one, closed: true }))
    expect(missing(ready(), { ...lists, accounts: closed }, today)).toBe("Choose an account")
  })

  it("is a category when it was hidden or removed meanwhile", () => {
    const hidden = lists.categories.map((one) =>
      one.id === category("Food") ? { ...one, hidden: true } : one,
    )
    expect(missing(ready(), { ...lists, categories: hidden }, today)).toBe("Pick a category")
    const inside = after(start(), ...type("570"), { do: "category", categoryId: lunch.id })
    expect(missing(inside, { ...lists, categories: hidden }, today)).toBe("Pick a category")
    expect(missing(ready(), { ...lists, categories: [] }, today)).toBe("Pick a category")
  })
})

describe("the accounts to choose from", () => {
  const namesIn = (draft: Draft, side: "from" | "to" = "from") => {
    const { accounts, people } = choicesFor(side, draft, lists)
    return [...accounts, ...people].map(({ name }) => name)
  }
  const names = (mode: Draft["mode"]) => namesIn(start(mode))

  it("are no loans, no closed ones, no people, and for income no cards", () => {
    expect(names("out")).toEqual(["Main bank", "Everyday card", "Savings"])
    expect(names("back")).toEqual(["Main bank", "Everyday card", "Savings"])
    expect(names("in")).toEqual(["Main bank", "Savings"])
  })

  it("hold the closed one that an old entry has already", () => {
    const old = entry({ accountId: idOf("Old bank"), categoryId: category("Food") })
    const draft = draftOf({ ...old, id: idOf("old"), version: 3 })
    expect(namesIn(draft)).toContain("Old bank")
  })

  it("hold a person only where a transfer goes or comes from", () => {
    for (const mode of ["out", "in", "back"] as const) expect(names(mode)).not.toContain("Ravi")
    expect(names("move")).toEqual(["Main bank", "Everyday card", "Bike loan", "Savings", "Ravi"])
    expect(namesIn(start("move"), "to")).toEqual(["Everyday card", "Bike loan", "Savings", "Ravi"])
  })

  it("hold the person that an old expense has already, which nobody paid back", () => {
    const old = entry({ accountId: ravi, categoryId: category("Food") })
    const draft = draftOf({ ...old, id: idOf("old"), version: 3 })
    expect(namesIn(draft)).toEqual(["Main bank", "Everyday card", "Savings", "Ravi"])
    expect(missing(draft, lists, today)).toBeNull()
  })

  it("never hold the one on the other side of a transfer", () => {
    const draft = after(start("move"), to(ravi))
    expect(namesIn(draft)).not.toContain("Ravi")
    expect(namesIn(draft, "to")).not.toContain("Main bank")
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
      goalId: null,
      beforeCheck: false,
      toBeforeCheck: false,
    })
  })

  it("is a transfer to a person who will pay it back, with the category kept", () => {
    const draft = after(start(), ...type("570"), pick("Food"), paidBackBy(ravi))
    expect(toEntry(draft)).toMatchObject({
      kind: "move",
      accountId: card,
      toAccountId: ravi,
      categoryId: category("Food"),
    })
  })

  it("has no category for a transfer", () => {
    const draft = after(start("move"), ...type("5"), to(loan))
    expect(toEntry(draft)).toMatchObject({ kind: "move", toAccountId: loan, categoryId: null })
  })
})

describe("a transfer", () => {
  const move = (...actions: DraftAction[]) => after(start("move"), ...actions)
  const sides = ({ accountId, toAccountId }: Draft) => [accountId, toAccountId]

  it("changes its sides, once there are two", () => {
    expect(sides(move({ do: "swap" }))).toEqual([bank, null])
    expect(sides(move(to(card), { do: "swap" }))).toEqual([card, bank])
  })

  it("never has one account on both sides: the other one takes its place", () => {
    expect(sides(move(to(card), pay(card)))).toEqual([card, bank])
    expect(sides(move(to(card), to(bank)))).toEqual([card, bank])
    expect(sides(move(to(bank)))).toEqual([null, bank])
  })

  it("can come from a person", () => {
    const draft = move(...type("1370"), pay(ravi), to(bank))
    expect(missing(draft, lists, today)).toBeNull()
    expect(toEntry(draft)).toMatchObject({ kind: "move", accountId: ravi, toAccountId: bank })
  })

  it("waits for another side when one was closed or is gone", () => {
    const draft = move(...type("5"), to(savings))
    const closed = (name: string) => ({
      ...lists,
      accounts: lists.accounts.map((one) => (one.name === name ? { ...one, closed: true } : one)),
    })
    expect(missing(draft, closed("Savings"), today)).toBe("Choose where it goes")
    expect(missing(draft, closed("Main bank"), today)).toBe("Choose where it comes from")
    expect(missing(move(...type("5"), to(ravi)), { ...lists, people: [] }, today)).toBe(
      "Choose where it goes",
    )
  })

  it("keeps a closed account that it had already, on either side", () => {
    const old = entry({ kind: "move", accountId: bank, toAccountId: idOf("Old bank") })
    const draft = draftOf({ ...old, id: idOf("old"), version: 3 })
    expect(missing(draft, lists, today)).toBeNull()
    expect(missing(after(draft, { do: "swap" }), lists, today)).toBeNull()
  })
})

describe("the shortcuts of a transfer", () => {
  const owing: MoneyLists["accounts"][number]["balance"] = -1_801_00
  const owe = (change: Partial<MoneyLists> = {}): MoneyLists => ({
    ...lists,
    accounts: lists.accounts.map((one) => (one.id === card ? { ...one, balance: owing } : one)),
    ...change,
  })
  const labels = (all: MoneyLists) => shortcutsIn(all, snapshot()).map(({ label }) => label)
  const take = (label: string, all = owe()): Shortcut => {
    const found = shortcutsIn(all, snapshot()).find((one) => one.label === label)
    if (found === undefined) throw new Error(`no shortcut ${label}`)
    return found
  }
  const press = (draft: Draft, label: string) =>
    withDebt(after(draft, { do: "shortcut", shortcut: take(label) }), {
      lists: owe(),
      snapshot: snapshot(),
    })

  it("are the cards with a balance, cash, savings and lending", () => {
    expect(labels(lists)).toEqual(["Save", "Lend"])
    expect(labels(owe())).toEqual(["Pay Everyday card", "Save", "Lend"])
    const cash = owe().accounts.map((one) => (one.id === savings ? { ...one, cash: true } : one))
    expect(labels(owe({ accounts: cash }))).toEqual([
      "Pay Everyday card",
      "Take out cash",
      "Save",
      "Lend",
    ])
  })

  it("fill in what is owed on a card, from the account that pays it", () => {
    const paid = press(start("move"), "Pay Everyday card")
    expect(toEntry(paid)).toMatchObject({
      kind: "move",
      accountId: bank,
      toAccountId: card,
      amount: 1_801_00,
    })
    expect(missing(paid, owe(), today)).toBeNull()
  })

  it("pay a bill from the account that it was made for, whichever pays the card since", () => {
    const facts = snapshot({
      accounts: [holds({ ...theCard, id: card }, -1_801_00)],
      bills: [bill({ accountId: card, amount: 1_801_00, paidFromId: savings })],
    })
    const pay = shortcutsIn(owe(), facts).find(({ kind }) => kind === "pay")
    expect(pay).toMatchObject({ fromId: savings, toId: card })
  })

  it("leave an amount that somebody typed, and take back one that they filled in", () => {
    const typed = press(after(start("move"), ...type("500")), "Pay Everyday card")
    expect(toEntry(typed).amount).toBe(500_00)
    const saved = press(press(start("move"), "Pay Everyday card"), "Save")
    expect(saved).toMatchObject({ toAccountId: savings, keypad: { written: "" }, filled: false })
  })

  it("lend leaves the choice of the person", () => {
    const draft = press(after(start("move"), to(savings)), "Lend")
    expect(draft).toMatchObject({ accountId: bank, toAccountId: null })
  })

  it("never take from the account that they go to, or from a closed one", () => {
    const only = owe({
      incomeAccountId: null,
      accounts: owe().accounts.map((one) => (one.id === bank ? { ...one, closed: true } : one)),
    })
    const from = shortcutsIn(only, snapshot()).map(({ fromId, toId }) => [fromId, toId])
    expect(from).toEqual([
      [null, card],
      [null, savings],
      [null, null],
    ])
  })
})

describe("an amount that was filled in", () => {
  const owing = (balance: MoneyLists["accounts"][number]["balance"]) => ({
    lists: {
      accounts: lists.accounts.map((one) => (one.id === card ? { ...one, balance } : one)),
    },
    snapshot: snapshot(),
  })
  const paying: DraftAction = {
    do: "shortcut",
    shortcut: { id: "pay", kind: "pay", label: "", fromId: bank, toId: card },
  }
  const filled = () => withDebt(after(start("move"), paying), owing(-1_801_00))

  it("is what is owed now, and nothing when that is not known or nothing is owed", () => {
    expect(toEntry(filled()).amount).toBe(1_801_00)
    expect(toEntry(withDebt(filled(), owing(-801_00))).amount).toBe(801_00)
    for (const nothing of [
      null,
      owing(0),
      owing(20_00),
      { ...owing(0), lists: { accounts: [] } },
    ]) {
      const draft = withDebt(filled(), nothing)
      expect(draft).toMatchObject({ keypad: { written: "" }, filled: false })
      expect(missing(draft, lists, today)).toBe("Enter an amount")
      expect(withDebt(draft, owing(-801_00)).keypad.written).toBe("801")
    }
  })

  it("stays in an entry that is changed, whose own amount is in the balance already", () => {
    const old = { ...entry({ amount: 570_00, accountId: card }), id: idOf("old"), version: 3 }
    const draft = after(draftOf(old), kind("move"), paying)
    expect(draft).toMatchObject({ accountId: bank, toAccountId: card, paysOff: null })
    expect(withDebt(draft, owing(-801_00)).keypad.written).toBe("570")
  })

  it("does not follow the balance any more once something else is there", () => {
    const again = {
      ...{ note: "Lunch", amount: 180_00, categoryId: lunch.id, accountId: card },
    } as unknown as OftenBought
    for (const action of [
      { do: "key", key: "5" },
      { do: "again", entry: again },
      { do: "next", id: idOf("next"), today },
    ] satisfies DraftAction[]) {
      const draft = after(filled(), action)
      expect(withDebt(draft, owing(-801_00))).toEqual(draft)
    }
  })

  it("goes on with the next key, and is then what somebody typed", () => {
    const draft = after(filled(), { do: "key", key: "5" })
    expect(draft).toMatchObject({ keypad: { written: "18015" }, filled: false })
  })

  it("starts again with the next key when it cannot be seen", () => {
    const draft = after(filled(), { do: "key", key: "5", afresh: true })
    expect(draft).toMatchObject({ keypad: { written: "5" }, filled: false })
  })

  it("is nothing that anybody would have to type again", () => {
    expect(isWritten(filled())).toBe(false)
    expect(isWritten(after(filled(), { do: "key", key: "5" }))).toBe(true)
  })
})

describe("something that will be paid back", () => {
  const owed = (personId: string | null) =>
    after(start(), ...type("570"), pick("Food"), paidBackBy(personId))

  it("needs somebody who does", () => {
    expect(missing(owed(null), lists, today)).toBe("Choose who pays")
    expect(missing(owed(idOf("Nobody")), lists, today)).toBe("Choose who pays")
    expect(missing(owed(ravi), lists, today)).toBeNull()
  })

  it("is an expense again once nobody does", () => {
    const draft = after(owed(ravi), { do: "payer", payer: null })
    expect(toEntry(draft)).toMatchObject({ kind: "out", toAccountId: null })
  })
})

describe("save and next", () => {
  it("keeps kind, account and day, and clears the rest", () => {
    const first = after(start("in"), ...type("570"), note("Salary"), pay(savings), {
      do: "date",
      date: "2026-12-20",
    })
    const next = after(first, { do: "next", id: idOf("next"), today })
    expect(next).toEqual({
      ...start("in"),
      id: idOf("next"),
      accountId: savings,
      accountChosen: true,
      date: "2026-12-20",
    })
  })

  it("keeps a day to come as well, for the next thing that is planned", () => {
    const first = after(start(), { do: "date", date: "2027-01-05" })
    expect(after(first, { do: "next", id: idOf("next"), today }).date).toBe("2027-01-05")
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
      goalId: null,
      beforeCheck: false,
      toBeforeCheck: false,
    })
  })

  it("keeps its category when only the note changes", () => {
    const draft = after(seen({ categoryId: category("Travel") }), note("lunch"))
    expect(draft.categoryId).toBe(category("Travel"))
  })

  it("keeps a hidden category and a closed account, which nothing is wrong with", () => {
    const draft = seen({ categoryId: idOf("Pets"), accountId: idOf("Old bank") })
    expect(missing(draft, lists, today)).toBeNull()
    expect(missing(after(draft, pick("Food")), lists, today)).toBeNull()
  })

  it("is an expense again when somebody pays it back", () => {
    const owed = { kind: "move", toAccountId: ravi, categoryId: category("Food") } as const
    expect(seen(owed)).toMatchObject({ mode: "out", payer: { personId: ravi }, toAccountId: null })
    expect(toEntry(seen(owed))).toMatchObject(owed)
    expect(seen({ kind: "move", toAccountId: ravi })).toMatchObject({ mode: "move", payer: null })
  })
})

describe("the answer to whether a check held it already", () => {
  const yes = (side: "from" | "to"): DraftAction => ({ do: "beforeCheck", side, is: true })
  const answers = ({ beforeCheck, toBeforeCheck }: Draft) => [beforeCheck, toBeforeCheck]
  const moved = () => after(start("move"), to(savings), yes("from"), yes("to"))

  it("starts at no, and is given for each side", () => {
    expect(answers(start("move"))).toEqual([false, false])
    expect(answers(after(start("move"), to(savings), yes("to")))).toEqual([false, true])
  })

  it("is asked again for another account or day, and not for an amount", () => {
    expect(answers(after(moved(), ...type("5"), note("Rent")))).toEqual([true, true])
    expect(answers(after(moved(), to(card)))).toEqual([true, false])
    expect(answers(after(moved(), pay(card)))).toEqual([false, true])
    expect(answers(after(moved(), { do: "swap" }))).toEqual([false, false])
    expect(answers(after(moved(), { do: "date", date: "2026-12-24" }))).toEqual([false, false])
    expect(answers(after(moved(), { do: "next", id: idOf("next"), today }))).toEqual([false, false])
  })

  it("is what was said of a changed entry, also when it comes back to where it was", () => {
    const old = entry({ accountId: bank, categoryId: category("Food"), beforeCheck: true })
    const draft = draftOf({ ...old, id: idOf("old"), version: 3 })
    expect(answers(draft)).toEqual([true, false])
    const away = after(draft, pay(card))
    expect(answers(away)).toEqual([false, false])
    expect(answers(after(away, pay(bank)))).toEqual([true, false])
  })
})

describe("something that is bought again", () => {
  const again = (change = {}): DraftAction => ({
    do: "again",
    entry: {
      ...{ id: idOf("tea"), amount: 30_00, note: "Tea", accountId: bank, categoryId: lunch.id },
      ...change,
    },
  })

  it("is filled in with everything but the day", () => {
    const draft = after(start(), again())
    expect(missing(draft, lists, today)).toBeNull()
    expect(toEntry(draft)).toMatchObject({
      ...{ amount: 30_00, note: "Tea", accountId: bank, categoryId: lunch.id, date: today },
    })
    expect(draft.id).toBe(idOf("new"))
  })

  it("is paid with the usual account when its own is closed", () => {
    expect(after(start(), again({ accountId: idOf("Old bank") })).accountId).toBe(card)
  })
})

describe("a word that was learned", () => {
  const taught = (categoryId: string): MoneyLists => ({
    ...lists,
    words: [{ kind: "out", words: "lunch", categoryId }],
  })

  it("wins over the list, and only for its kind", () => {
    const typed = reduceDraft(start(), note("Lunch"), taught(category("Travel")))
    expect(typed.categoryId).toBe(category("Travel"))
    const earned = reduceDraft(start("in"), note("Lunch"), taught(category("Travel")))
    expect(earned.categoryId).toBeNull()
  })

  it("picks nothing that is hidden", () => {
    expect(reduceDraft(start(), note("Lunch"), taught(idOf("Pets"))).categoryId).toBeNull()
  })
})
