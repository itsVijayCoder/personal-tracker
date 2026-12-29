import { beforeAll, describe, expect, it } from "vitest"
import type { MoneyLists } from "@/modules/money/domain"
import { type MoneySnapshot, saveItemInput } from "@/modules/timeline/domain"
import {
  accountRow,
  cardRow,
  categoryRow,
  checkRow,
  idOf,
  personRow,
  startTypes,
} from "../../../../tests/fixtures/lists"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { openMoney } from "../../../../tests/memory/money-app"
import {
  type Draft,
  type DraftAction,
  draftToPayBack,
  effectText,
  isPlanned,
  keypadOf,
  missing,
  newDraft,
  reduceDraft,
  savedText,
  toItem,
  wayBack,
} from "."

const today = "2026-12-25"
const back = "2027-01-05"
const [bank, card, ravi, meena] = ["Main bank", "Everyday card", "Ravi", "Meena"].map(idOf) as [
  string,
  string,
  string,
  string,
]
let lists: MoneyLists
let snapshot: MoneySnapshot
beforeAll(async () => {
  const app = await openMoney({
    accountTypes: startTypes,
    accounts: [
      accountRow("Main bank"),
      cardRow("Everyday card"),
      personRow("Ravi"),
      personRow("Meena"),
    ],
    balanceChecks: [
      checkRow("Main bank", 20_000_00),
      checkRow("Everyday card", 0),
      checkRow("Ravi", 0),
      checkRow("Meena", -300_00),
    ],
    categories: [categoryRow("Food")],
    settings: [settingsRow({ payAccountId: bank, incomeAccountId: bank })],
  })
  lists = await app.lists()
  snapshot = await app.snapshot()
})

const act = (draft: Draft, ...actions: DraftAction[]) =>
  actions.reduce((now, action) => reduceDraft(now, action, lists), draft)
const move = (from: string, to: string, ...actions: DraftAction[]) =>
  act(
    { ...newDraft({ id: idOf("new"), mode: "move", today }, lists), keypad: keypadOf(1_000_00) },
    { do: "account", accountId: from },
    { do: "to", accountId: to },
    ...actions,
  )
const on: DraftAction = { do: "backOn", backOn: back }
const say = { amount: (paise: number) => `₹${String(paise / 100)}`, day: (date: string) => date }

describe("the day on which lent money comes back", () => {
  it("is planned the other way round, in one go with what was lent", () => {
    const draft = move(bank, ravi, on)
    expect(isPlanned(draft, today)).toBe(true)
    const sent = toItem(draft, lists, today)
    expect(sent).toMatchObject({
      ...{ entryKind: "move", label: "move", accountId: ravi, toAccountId: bank },
      ...{ name: "Ravi pays back", amount: 1_000_00, rule: { repeats: "once" }, startsOn: back },
      entry: { kind: "move", accountId: bank, toAccountId: ravi, date: today },
    })
    expect(saveItemInput.safeParse(sent).success).toBe(true)
  })

  it("is the day on which you pay back what you borrow", () => {
    const sent = toItem(move(ravi, bank, on), lists, today)
    expect(sent).toMatchObject({ accountId: bank, toAccountId: ravi, name: "Pay Ravi back" })
  })

  it("brings nothing back to a card", () => {
    const sent = toItem(move(card, ravi, on), lists, today)
    expect(sent).toMatchObject({ accountId: ravi, toAccountId: bank })
  })

  it("is only asked about something new that makes more open between you", () => {
    expect(wayBack(move(bank, ravi), lists)).not.toBeNull()
    expect(wayBack(move(bank, card), lists)).toBeNull()
    expect(wayBack(move(ravi, meena), lists)).toBeNull()
    // You owe Meena already.
    expect(wayBack(move(bank, meena), lists)).toBeNull()
    expect(wayBack(move(meena, bank), lists)).not.toBeNull()
    expect(wayBack(move(bank, ravi, { do: "date", date: back }), lists)).not.toBeNull()
  })

  it("goes when nothing is lent any more, or when it repeats", () => {
    expect(move(bank, ravi, on, { do: "to", accountId: card }).backOn).toBeNull()
    expect(move(bank, ravi, on, { do: "mode", mode: "out" }).backOn).toBeNull()
    const repeat = { unit: "month", every: 1 } as const
    expect(move(bank, ravi, on, { do: "repeat", repeat }).backOn).toBeNull()
    expect(move(bank, ravi, { do: "repeat", repeat }, on)).toMatchObject({ repeat: null })
    expect(move(bank, ravi, on, { do: "to", accountId: ravi }).backOn).toBe(back)
  })

  it("has to be after today, and is left out when the money moves later itself", () => {
    expect(missing(move(bank, ravi, on), lists, today)).toBeNull()
    expect(missing(move(bank, ravi, on), lists, back)).toBe("Choose a later day to pay back")
    const ahead = move(bank, ravi, on, { do: "date", date: "2026-12-30" })
    expect(toItem(ahead, lists, today)).toMatchObject({
      ...{ accountId: bank, toAccountId: ravi, startsOn: "2026-12-30" },
    })
    expect(toItem(ahead, lists, today).entry).toBeUndefined()
  })

  it("is said before and after it is saved", () => {
    const lent = move(bank, ravi, on)
    expect(effectText(snapshot, lent, lists, say)).toBe(
      "Ravi will owe you ₹1000. Safe to spend: ₹9000. Ravi pays back on 2027-01-05.",
    )
    expect(savedText(lent, lists, { ...say, snapshot })).toBe(
      "₹1000 moved. Lent to Ravi. Ravi pays back on 2027-01-05",
    )
  })
})

describe("the Add screen for a person", () => {
  const open = (name: string, balance: number, how: "all" | "part" = "all") => {
    const person = lists.people.find((one) => one.name === name)
    if (person === undefined) throw new Error("nobody")
    return draftToPayBack({ ...person, balance }, lists, { id: idOf("new"), today, how })
  }

  it("has all that they owe you, on its way to the usual bank", () => {
    expect(open("Ravi", 1_370_00)).toMatchObject({
      ...{ mode: "move", accountId: ravi, toAccountId: bank, filled: true },
      keypad: keypadOf(1_370_00),
    })
  })

  it("has all that you owe them, from there", () => {
    expect(open("Meena", -300_00)).toMatchObject({
      ...{ accountId: bank, toAccountId: meena, keypad: keypadOf(300_00) },
    })
  })

  it("calls it after what it is, once it is for a day to come", () => {
    const later = { ...open("Meena", -300_00), date: back } as const
    expect(toItem(later, lists, today)).toMatchObject({ name: "Pay Meena back", startsOn: back })
  })

  it("asks for the amount when it is only a part", () => {
    expect(open("Ravi", 1_370_00, "part").keypad.written).toBe("")
  })
})
