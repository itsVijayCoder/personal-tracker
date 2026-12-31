import { beforeAll, describe, expect, it } from "vitest"
import type { MoneyLists } from "@/modules/money/domain"
import { type MoneySnapshot, saveItemInput } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import {
  accountRow,
  cardRow,
  categoryRow,
  checkRow,
  formOf,
  idOf,
  itemRow,
  personRow,
  startTypes,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { openMoney } from "../../../../tests/memory/money-app"
import {
  type Draft,
  type DraftAction,
  draftForPlan,
  draftToPayBack,
  effectText,
  isPlanned,
  keypadOf,
  missing,
  newDraft,
  reduceDraft,
  savedText,
  toEntry,
  toItem,
  tooMuchPlanned,
  wayBack,
  withDebt,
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

describe("what was filled in to pay somebody back", () => {
  const planned = itemRow("Ravi pays back", {
    ...({ entryKind: "move", label: "move", accountId: ravi, toAccountId: bank } as const),
    ...{ amount: 1_000_00, rule: { repeats: "once" }, startsOn: back, since: 1 },
  })
  /** What is known once Ravi owes ₹1,370, of which ₹1,000 has a day. */
  const factsOf = async () => {
    const app = await openMoney({
      accountTypes: startTypes,
      accounts: [accountRow("Main bank"), personRow("Ravi"), personRow("Meena")],
      balanceChecks: [
        checkRow("Main bank", 20_000_00),
        checkRow("Ravi", 1_370_00),
        checkRow("Meena", 0),
      ],
      items: [planned],
      settings: [settingsRow({ payAccountId: bank, incomeAccountId: bank })],
    })
    return { app, lists: await app.lists(), snapshot: await app.snapshot() }
  }
  const itemIn = ({ items }: MoneySnapshot) => {
    const item = items.find((one) => one.item.id === planned.id)?.item
    if (item === undefined) throw new Error("no plan")
    return item
  }
  const inFull = (id: string) => ({ id: idOf(id), today, how: "all" }) as const

  it("is what is left by now, and is sent as such", async () => {
    const { app, lists: there, snapshot: before } = await factsOf()
    const all = draftToPayBack({ id: ravi, balance: 1_370_00 }, there, inFull("all"))
    const plan = draftForPlan(itemIn(before), { id: idOf("plan"), today })
    expect(plan).toMatchObject({ note: "Ravi pays back", keypad: keypadOf(1_000_00) })
    await app.saveEntry({
      ...toEntry(draftToPayBack({ id: ravi, balance: 0 }, there, inFull("part"))),
      ...{ accountId: ravi, toAccountId: bank, amount: 400_00, fills: undefined },
    })
    const now = { lists: await app.lists(), snapshot: await app.snapshot() }
    expect(toEntry(withDebt(all, now))).toMatchObject({ amount: 970_00, fills: ravi })
    expect(toEntry(withDebt(plan, now))).toMatchObject({ amount: 600_00, fills: planned.id })
  })

  it.each([
    ["turned round", { accountId: bank, toAccountId: ravi }],
    ["made to repeat", { rule: { repeats: "week", every: 1 } }],
  ] as const)("is nothing once the plan was %s on another device", async (_, change) => {
    const { app, lists: there, snapshot: before } = await factsOf()
    const plan = draftForPlan(itemIn(before), { id: idOf("plan"), today })
    await app.saveItem({ ...formOf(planned, planned.startsOn), ...change })
    const now = { lists: await app.lists(), snapshot: await app.snapshot() }
    expect(itemIn(now.snapshot)).toMatchObject({ ...change, amount: 1_000_00, since: null })
    expect(missing(withDebt(plan, now), there, today)).toBe("Enter an amount")
  })

  it("is no more than is owed on the loan that it goes to", async () => {
    const loan = accountRow("Bike loan", { typeId: typeOf("Loan").id, position: 1 })
    const owes = async (owed: number) => {
      const app = await openMoney({
        accountTypes: startTypes,
        accounts: [accountRow("Main bank"), loan, personRow("Ravi")],
        balanceChecks: [
          ...[checkRow("Main bank", 20_000_00), checkRow("Bike loan", -owed)],
          checkRow("Ravi", 1_370_00),
        ],
        items: [
          planned,
          itemRow("Bike loan payment", {
            ...{ entryKind: "move", label: "loan", toAccountId: loan.id, seriesId: loan.id },
            ...{ rateBps: 0, startsOn: "2027-01-05" },
          }),
        ],
        settings: [settingsRow({ payAccountId: bank, incomeAccountId: bank })],
      })
      const [there, now] = [await app.lists(), await app.snapshot()]
      const all = draftToPayBack({ id: ravi, balance: 1_370_00 }, there, inFull("all"))
      const draft = { ...all, toAccountId: loan.id }
      return { draft: withDebt(draft, { lists: there, snapshot: now }), there, app }
    }
    const { draft, app } = await owes(300_00)
    expect(toEntry(draft)).toMatchObject({ amount: 300_00, fills: ravi })
    await app.saveEntry(toEntry(draft))
    expect((await app.account("Bike loan")).balance).toBe(0)
    // Less than anybody may type.
    const last = await owes(50)
    expect(toEntry(last.draft)).toMatchObject({ amount: 50 })
    expect(missing(last.draft, last.there, today)).toBeNull()
    expect(missing({ ...last.draft, filled: false }, last.there, today)).toBe("Use ₹1 or more")
    await last.app.saveEntry(toEntry(last.draft))
    // Nothing is owed there, so there is nothing to fill in.
    expect((await owes(0)).draft).toMatchObject({ filled: false, keypad: { written: "" } })
  })

  it("is an amount like any other once somebody types it, or it goes another way", async () => {
    const { lists: there } = await factsOf()
    const all = draftToPayBack({ id: ravi, balance: 1_370_00 }, there, inFull("all"))
    const after = (action: DraftAction) => toEntry(reduceDraft(all, action, there)).fills
    expect(after({ do: "key", key: "1", afresh: true })).toBeUndefined()
    expect(after({ do: "swap" })).toBeUndefined()
    expect(after({ do: "account", accountId: meena })).toBeUndefined()
    expect(after({ do: "note", note: "Lunch" })).toBe(ravi)
  })

  it("says before it is stored what stays planned", async () => {
    const { lists: there, snapshot: now } = await factsOf()
    const pays = (amount: number) =>
      effectText(
        now,
        {
          ...draftToPayBack({ id: ravi, balance: 1 }, there, inFull("part")),
          keypad: keypadOf(amount),
        },
        there,
        say,
      )
    expect(pays(400_00)).toContain("₹600 stays planned for 2027-01-05.")
    expect(pays(1_000_00)).not.toContain("planned")
  })

  it("cannot be planned for more than has no day yet", async () => {
    const facts = await factsOf()
    const later = (amount: number, date: DateKey = back) =>
      tooMuchPlanned(
        {
          ...draftToPayBack({ id: ravi, balance: 1 }, facts.lists, inFull("part")),
          ...{ keypad: keypadOf(amount), date },
        },
        facts,
        say.amount,
      )
    expect(later(370_00)).toBeNull()
    expect(later(371_00)).toBe("₹370 with Ravi has no day yet")
    // Paid today, it is an entry, and may be more than is open.
    expect(later(2_000_00, today)).toBeNull()
  })
})
