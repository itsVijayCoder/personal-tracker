import { beforeEach, describe, expect, it } from "vitest"
import type { MoneyLists } from "@/modules/money/domain"
import { type MoneySnapshot, safeToSpend, settleInput } from "@/modules/timeline/domain"
import type { DateKey } from "@/shared/date"
import { formatAmount } from "@/shared/money"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  startCategories,
  startTypes,
  typeOf,
} from "../../../../tests/fixtures/lists"
import { settingsRow } from "../../../../tests/fixtures/settings"
import { type MoneyApp, openMoney } from "../../../../tests/memory/money-app"
import {
  amountOf,
  askedOf,
  billsToPay,
  type Draft,
  type DraftAction,
  draftOf,
  draftToPay,
  draftToSettle,
  effectText,
  isWritten,
  keypadOf,
  letsGo,
  missing,
  newDraft,
  reduceDraft,
  savedText,
  sendingOf,
  shortcutsIn,
  toEntry,
  withDebt,
} from "."
import { billsOn } from "./bill-offers"
import { entryIn, withPaid } from "./offers"

/*
 * ₹3,000 of shoes were bought with the everyday card on 10 December, so its bill of the 20th is
 * ₹3,000, due on 8 January, and ₹400 more on the 21st. Rent of ₹2,000 is due on the 5th. The main
 * bank held ₹50,000 on 20 December.
 */
const [bank, card] = [idOf("Main bank"), idOf("Everyday card")]
const [house, food] = [categoryOf("House").id, categoryOf("Food").id]
const monthly = { rule: { repeats: "month", every: 1, day: 5 }, categoryId: house } as const
const rent = itemRow("Rent", { ...monthly, amount: 2_000_00, startsOn: "2027-01-05" })

let app: MoneyApp
let lists: MoneyLists
let facts: MoneySnapshot
let now: Draft

/** Opens the Add screen on a day, once the job has done its work. */
async function openOn(
  today: DateKey,
  mode: Draft["mode"] = "out",
  items = [rent],
  more: { accounts: ReturnType<typeof accountRow>[]; checks: ReturnType<typeof checkRow>[] } = {
    ...{ accounts: [], checks: [] },
  },
) {
  app = await openMoney({
    accountTypes: startTypes,
    accounts: [
      accountRow("Main bank"),
      cardRow("Everyday card", { position: 1 }),
      accountRow("Savings", { position: 2, typeId: typeOf("Savings").id }),
      ...more.accounts,
    ],
    balanceChecks: [
      checkRow("Main bank", 50_000_00),
      checkRow("Everyday card", 0, { date: "2026-12-01" }),
      checkRow("Savings", 0),
      ...more.checks,
    ],
    categories: startCategories,
    settings: [settingsRow({ payAccountId: bank, incomeAccountId: bank })],
    transactions: [
      entryRow("Shoes", { accountId: card, amount: 3_000_00, date: "2026-12-10" }),
      entryRow("Socks", { accountId: card, amount: 400_00, date: "2026-12-21" }),
    ],
    items,
  })
  app.clock.today = today
  await app.assumeBills()
  await app.assumeBills()
  await look()
  now = newDraft({ id: idOf("new"), mode, today }, lists)
}
async function look() {
  lists = await app.lists()
  facts = await app.snapshot()
}
const act = (...actions: DraftAction[]) => {
  for (const action of actions) now = reduceDraft(shown(), action, lists)
}
/** As the screen draws it, with the amount that stands for a debt. */
const shown = () => withDebt(now, { lists, snapshot: facts })
const typed = (amount: number) => {
  now = { ...now, keypad: keypadOf(amount), filled: false, paysOff: null }
}
const offers = () => askedOf(shown(), facts)
/** The items that are asked about, then the bills of cards by their statement day. */
const asked = () => [
  ...offers().offers.map(({ match, answer }) => [match.id, answer]),
  ...offers().bills.map(({ bill, answer }) => [bill.statementDate, answer]),
]
const say = (is: boolean, place = 0) => {
  const offer = offers().offers[place]
  if (offer === undefined) throw new Error("nothing is asked")
  act({ do: "pays", match: offer.match, is })
}
/** About the bill of the card that is asked about last. */
const sayOfBill = (is: boolean) => {
  const bill = offers().bills.at(-1)
  if (bill === undefined) throw new Error("no bill is asked about")
  act({ do: "paysBill", offer: bill, is })
}
const held = async () => ({
  bank: (await app.account("Main bank")).balance,
  card: (await app.account("Everyday card")).balance,
})
const words = {
  amount: (amount: number) => formatAmount(amount, { sign: "₹", grouping: "indian" }),
  day: (date: string) => `the ${date.slice(8)}.${date.slice(5, 7)}`,
}
const effect = () => effectText(facts, shown(), lists, words)
async function send() {
  const sent = sendingOf(shown(), lists, facts)
  if (sent.as === "entry") await app.saveEntry(sent.input)
  else if (sent.as === "plan") await app.saveItem(sent.input)
  else if (sent.as === "settle") await app.settle(sent.input)
  else await app.payBill(sent.input)
  return sent
}

const never = (): never => {
  throw new Error("nothing is asked")
}

const forHouse: DraftAction = { do: "category", categoryId: house }
const toCard: DraftAction = { do: "to", accountId: card }
const payCard = () => {
  const shortcut = shortcutsIn(lists, facts).find(({ kind }) => kind === "pay")
  if (shortcut === undefined) throw new Error("no card to pay")
  act({ do: "shortcut", shortcut })
}

describe("a bill that is due", () => {
  beforeEach(async () => {
    await openOn("2027-01-04")
  })

  it("is offered once the amount and the category are there, and is on when they are alike", () => {
    act(forHouse)
    expect(asked()).toEqual([])
    typed(1_900_00)
    expect(asked()).toEqual([[rent.id, "yes"]])
    typed(300_00)
    expect(asked()).toEqual([[rent.id, "no"]])
    act({ do: "category", categoryId: food })
    expect(asked()).toEqual([])
  })

  it("is settled with what was really paid", async () => {
    act(forHouse)
    typed(1_900_00)
    // ₹2,000 was kept for it.
    expect(effect()).toBe(`Safe to spend: ${words.amount(safeToSpend(facts).amount + 100_00)}.`)
    expect(savedText(shown(), lists, { ...words, snapshot: facts })).toBe("₹1,900 paid for Rent")
    const { as } = await send()
    expect(as).toBe("settle")
    const before = facts
    await look()
    expect(safeToSpend(facts).raw).toBe(safeToSpend(before).raw + 100_00)
    expect(await app.rows("settlements")).toMatchObject([{ date: "2027-01-05", result: "paid" }])
  })

  it("stays due when somebody says that it is something else", async () => {
    act(forHouse)
    typed(1_900_00)
    say(false)
    expect(asked()).toEqual([[rent.id, "no"]])
    const { as, input } = await send()
    expect([as, input]).toMatchObject(["entry", { notFor: [rent.id] }])
    expect(await app.rows("settlements")).toEqual([])
  })

  it("can be paid with quite another amount, once somebody says so", async () => {
    act(forHouse)
    typed(300_00)
    say(true)
    expect(asked()).toEqual([[rent.id, "yes"]])
    expect((await send()).as).toBe("settle")
    expect((await held()).bank).toBe(49_700_00)
  })

  it("is asked about when the entry is to repeat, as it seems to do so already", async () => {
    act(forHouse, { do: "repeat", repeat: { unit: "month", every: 1 } })
    typed(2_000_00)
    expect(asked()).toEqual([[rent.id, null]])
    expect(askedOf(now, facts).isAsking).toBe(true)
    expect(effect()).toBe("")
    say(true)
    // It is that one, so nothing new repeats.
    expect(now.repeat).toBeNull()
    say(false)
    act({ do: "repeat", repeat: { unit: "month", every: 1 } })
    expect((await send()).as).toBe("plan")
    expect(await app.rows("items")).toHaveLength(2)
  })

  it("is asked about again when the entry is to repeat after all", async () => {
    act(forHouse)
    typed(300_00)
    say(true)
    act({ do: "repeat", repeat: { unit: "month", every: 1 } })
    expect(asked()).toEqual([[rent.id, "no"]])
    const promised = effect()
    expect((await send()).as).toBe("plan")
    await look()
    expect(promised).toContain(words.amount(safeToSpend(facts).amount))
  })

  it("is asked one after another when there is more than one", async () => {
    const garage = itemRow("Garage", { ...monthly, amount: 2_100_00, startsOn: "2027-01-05" })
    await openOn("2027-01-04", "out", [rent, garage])
    act(forHouse, { do: "note", note: "rent" })
    typed(2_000_00)
    expect(asked()).toEqual([[rent.id, "yes"]])
    say(false)
    expect(asked()).toEqual([
      [rent.id, "no"],
      [garage.id, null],
    ])
    say(true, 1)
    expect(asked().at(-1)).toEqual([garage.id, "yes"])
    expect(await send()).toMatchObject({ as: "settle", input: { itemId: garage.id } })
  })

  it("of a card is lowered by any transfer to it, unless somebody says no", async () => {
    await openOn("2027-01-04", "move")
    act(toCard)
    typed(1_000_00)
    expect(asked()).toEqual([["2026-12-20", "yes"]])
    // The bill of ₹3,000 leaves besides, so ₹600 more than is owed.
    sayOfBill(false)
    expect(effect()).toBe("Not new spending. Safe to spend: ₹34,000.")
    sayOfBill(true)
    expect(effect()).toBe("₹2,000 is left on the bill due the 08.01.")
    typed(3_000_00)
    expect(effect()).toBe("Pays the bill due the 08.01.")
    expect((await send()).as).toBe("entry")
    await look()
    typed(200_00)
    expect(asked()).toEqual([])
    expect(effect()).toBe("Not new spending.")
  })

  it("of a card stays as it was when a transfer is not for it", async () => {
    await openOn("2027-01-04", "move")
    act(toCard)
    typed(300_00)
    sayOfBill(false)
    expect(await send()).toMatchObject({ as: "entry", input: { paysBill: null } })
    await look()
    expect(billsToPay(facts)).toMatchObject([{ left: 3_000_00 }])
  })
})

describe("the effect of a change to a bill that the app took as paid", () => {
  const becomes = async () => {
    const promised = effect()
    await send()
    const before = facts
    await look()
    expect(safeToSpend(facts).amount).not.toBe(safeToSpend(before).amount)
    expect(promised).toContain(`Safe to spend: ${words.amount(safeToSpend(facts).amount)}.`)
  }
  beforeEach(async () => {
    await openOn("2027-01-12")
  })

  it("is what is safe to spend once its purchase was corrected", async () => {
    const { entry } = await app.entry({ id: idOf("Shoes") })
    if (entry === null) throw new Error("not stored")
    now = draftOf(entry)
    act({ do: "category", categoryId: food })
    typed(2_500_00)
    await becomes()
    expect(await held()).toEqual({ bank: 45_500_00, card: -400_00 })
  })

  it("is that of a refund too", async () => {
    act({ do: "mode", mode: "back" }, { do: "category", categoryId: food })
    act({ do: "account", accountId: card }, { do: "date", date: "2027-01-03" })
    typed(1_000_00)
    await becomes()
    expect(await held()).toEqual({ bank: 45_600_00, card: 0 })
  })
})

describe("a bill of which the app took a planned transfer as a part", () => {
  const part = itemRow("Card part", {
    ...{ entryKind: "move", accountId: bank, toAccountId: card, amount: 1_000_00 },
    ...{ rule: { repeats: "once" }, startsOn: "2027-01-03" },
  })

  it.each([
    [true, 2_000_00],
    [false, 3_000_00],
  ])(
    "A62: is paid with the amount on the screen, whether it is that one (%s)",
    async (is, paid) => {
      await openOn("2027-01-04", "move", [part])
      expect(await held()).toEqual({ bank: 49_000_00, card: -2_400_00 })
      const [bill] = billsToPay(facts)
      if (bill === undefined) throw new Error("no bill")
      now = draftToPay(bill, { id: idOf("new"), today: "2027-01-04" })
      expect(amountOf(shown().keypad).amount).toBe(2_000_00)
      say(is)
      await send()
      expect(await held()).toEqual({ bank: 50_000_00 - paid, card: paid - 3_400_00 })
    },
  )
})

describe("the amount of a bill, once the entry goes elsewhere", () => {
  const elsewhere: [string, DraftAction[]][] = [
    ["to another account", [{ do: "to", accountId: idOf("Savings") }]],
    ["the other way round", [{ do: "swap" }]],
    ["as an expense", [{ do: "mode", mode: "out" }, forHouse]],
  ]
  it.each(elsewhere)("stays as if it was typed: %s", async (_, actions) => {
    await openOn("2027-01-04", "move")
    const [bill] = billsToPay(facts)
    if (bill === undefined) throw new Error("no bill")
    now = draftToPay(bill, { id: idOf("new"), today: "2027-01-04" })
    act(...actions)
    expect(amountOf(shown().keypad).amount).toBe(3_000_00)
    expect(shown().paysOff).toBeNull()
    expect((await send()).as).toBe("entry")
  })
})

describe("a bill that the app took as paid", () => {
  beforeEach(async () => {
    await openOn("2027-01-12", "move")
    expect(await held()).toEqual({ bank: 45_000_00, card: -400_00 })
  })

  it("is asked about by a transfer to its card, whatever the amount is", async () => {
    act(toCard)
    typed(500_00)
    expect(asked()).toEqual([["2026-12-20", null]])
    expect(effect()).toBe("")
    sayOfBill(false)
    expect(effect()).toMatch(/^Not new spending\. /)
    await send()
    expect(await held()).toEqual({ bank: 44_500_00, card: 100_00 })
  })

  it("is not what another transfer pays, and neither is a newer bill with nothing on it", async () => {
    await openOn("2027-02-22", "move")
    act(toCard)
    typed(300_00)
    // That of January has the shoes too, as no job ran before. Nothing was bought since.
    expect(asked()).toEqual([["2027-01-20", null]])
    sayOfBill(false)
    expect(effect()).toMatch(/^Not new spending\. /)
    sayOfBill(true)
    expect(effect()).toContain("₹3,100 is left on the bill due the 08.03.")
  })

  it("gives way to the transfer, so that both accounts stay as they were", async () => {
    act(toCard)
    typed(3_000_00)
    // The same amount can still be for something else.
    expect(asked()).toEqual([["2026-12-20", null]])
    sayOfBill(true)
    expect(effect()).toBe("Pays the bill due the 08.01.")
    expect(await send()).toMatchObject({ as: "entry", input: { paysBill: "2026-12-20" } })
    expect(await held()).toEqual({ bank: 45_000_00, card: -400_00 })
  })

  it("keeps what is missing open when less was paid", async () => {
    act(toCard)
    typed(1_000_00)
    sayOfBill(true)
    expect(effect()).toContain("₹2,000 is left on the bill due the 08.01.")
    await send()
    await look()
    expect(await held()).toEqual({ bank: 47_000_00, card: -2_400_00 })
    expect(billsToPay(facts)).toMatchObject([{ left: 2_000_00 }])
  })

  it("gives way to it also when that was said to be something else at first", async () => {
    act(toCard)
    typed(3_000_00)
    sayOfBill(false)
    await send()
    await look()
    const { entry: before } = await app.entry({ id: now.id })
    if (before === null) throw new Error("not stored")
    now = draftOf(before)
    expect(asked()).toEqual([["2026-12-20", "no"]])
    sayOfBill(true)
    const entry = entryIn(shown(), facts)
    const promised = withPaid(facts, { ...offers(), entry, before })
    await send()
    await look()
    expect(await held()).toEqual({ bank: 45_000_00, card: -400_00 })
    expect(billsOn(promised, card)).toEqual(billsOn(facts, card))
    expect([promised.assumed, facts.assumed].map((all) => all.map(({ id }) => id))).toEqual([
      [expect.any(String)],
      [expect.any(String)],
    ])
  })

  it("is asked about by Pay card, which then pays what was on the bill", async () => {
    payCard()
    expect(amountOf(shown().keypad).amount).toBe(400_00)
    expect(asked()).toEqual([["2026-12-20", null]])
    sayOfBill(true)
    expect(amountOf(shown().keypad).amount).toBe(3_000_00)
    expect(asked()).toEqual([["2026-12-20", "yes"]])
    sayOfBill(false)
    expect(amountOf(shown().keypad).amount).toBe(400_00)
    sayOfBill(true)
    expect(await send()).toMatchObject({
      as: "pay-bill",
      input: { statementDate: "2026-12-20", entry: { paysBill: "2026-12-20" } },
    })
    expect(await held()).toEqual({ bank: 45_000_00, card: -400_00 })
  })

  it("leaves the newer bill that was opened to be paid, with its own amount", async () => {
    await openOn("2027-01-22", "move")
    const [open] = billsToPay(facts)
    if (open === undefined) throw new Error("no bill")
    // More than what is on the bill was bought since.
    const later = { accountId: card, categoryId: food, amount: 200_00, date: "2027-01-21" } as const
    await app.saveEntry({
      ...{ id: idOf("later"), version: 0, kind: "out", toAccountId: null, note: "" },
      ...{ ...later, beforeCheck: false, toBeforeCheck: false },
    })
    await look()
    now = draftToPay(open, { id: idOf("new"), today: "2027-01-22" })
    const amount = () => amountOf(shown().keypad).amount
    expect([amount(), asked()]).toEqual([400_00, [["2026-12-20", null]]])
    sayOfBill(true)
    expect(amount()).toBe(3_000_00)
    act({ do: "paysBill", offer: offers().bills[0] ?? never(), is: false })
    expect([amount(), asked()]).toEqual([
      400_00,
      [
        ["2026-12-20", "no"],
        ["2027-01-20", "yes"],
      ],
    ])
    expect(await send()).toMatchObject({
      as: "pay-bill",
      input: { statementDate: "2027-01-20", entry: { amount: 400_00, paysBill: "2027-01-20" } },
    })
    expect(await held()).toEqual({ bank: 44_600_00, card: -200_00 })
  })

  it("asks again once the day moves into the time of another bill", async () => {
    await openOn("2027-01-22", "move")
    act(toCard)
    typed(3_000_00)
    sayOfBill(false)
    const answered = [
      ["2026-12-20", "no"],
      ["2027-01-20", "yes"],
    ]
    expect(asked()).toEqual(answered)
    act({ do: "date", date: "2027-01-21" })
    expect(asked()).toEqual(answered)
    act({ do: "date", date: "2027-01-08" })
    expect([asked(), offers().isAsking]).toEqual([[["2026-12-20", null]], true])
    sayOfBill(true)
    await send()
    expect(await held()).toEqual({ bank: 45_000_00, card: -400_00 })
  })

  it("has no amount to fill in while the figures are being read again", () => {
    payCard()
    sayOfBill(true)
    expect(amountOf(withDebt(now, null).keypad).amount).toBeNull()
  })

  it("gives way to an expense that was dated back", async () => {
    act({ do: "mode", mode: "out" }, forHouse, { do: "date", date: "2027-01-06" })
    typed(2_200_00)
    expect(asked()).toEqual([[rent.id, "yes"]])
    await send()
    expect((await held()).bank).toBe(44_800_00)
  })

  it("is asked about when an entry is changed into a transfer to the card", async () => {
    act({ do: "mode", mode: "out" }, { do: "category", categoryId: food })
    typed(3_000_00)
    await send()
    await look()
    const { entry } = await app.entry({ id: now.id })
    if (entry === null) throw new Error("not stored")
    now = draftOf(entry)
    expect(asked()).toEqual([])
    act({ do: "mode", mode: "move" }, toCard)
    expect(asked()).toEqual([["2026-12-20", null]])
    sayOfBill(true)
    expect(await send()).toMatchObject({ as: "entry", input: { version: 1 } })
    expect(await held()).toEqual({ bank: 45_000_00, card: -400_00 })
  })

  it("is asked about when a transfer that paid something else goes to the card instead", async () => {
    const saving = itemRow("Saving", {
      ...({ entryKind: "move", label: "move", toAccountId: idOf("Savings") } as const),
      ...{ amount: 3_000_00, startsOn: "2027-01-12", rule: { repeats: "once" } },
    })
    await openOn("2027-01-12", "move", [saving])
    act({ do: "to", accountId: idOf("Savings") })
    typed(3_000_00)
    expect((await send()).as).toBe("settle")
    await look()
    const { entry } = await app.entry({ id: now.id })
    if (entry === null) throw new Error("not stored")
    now = draftOf(entry)
    expect(letsGo(now, facts, { isDeleted: false })).toBeNull()
    act(toCard)
    expect(letsGo(now, facts, { isDeleted: false })).toMatchObject({ name: "Saving" })
    expect(asked()).toEqual([["2026-12-20", null]])
    sayOfBill(true)
    // Skipped or still to go, the date of the saving makes two figures of it.
    expect(effect()).toBe(
      "Pays the bill due the 08.01. Safe to spend depends on what you say about Saving.",
    )
  })

  it("can lack less than anybody may type, also when a planned transfer pays it", async () => {
    const few = itemRow("To the card", {
      ...({ entryKind: "move", label: "move", toAccountId: card } as const),
      ...{ amount: 1_000_00, startsOn: "2027-01-05", rule: { repeats: "once" } },
    })
    await openOn("2027-01-05", "move", [few])
    act({ do: "account", accountId: bank }, toCard)
    typed(2_999_50)
    say(false)
    sayOfBill(true)
    await send()
    await look()
    const [bill] = billsToPay(facts)
    if (bill === undefined) throw new Error("no bill")
    now = draftToPay(bill, { id: idOf("rest"), today: facts.today })
    say(true)
    expect(asked()).toEqual([
      [few.id, "yes"],
      ["2026-12-20", "yes"],
    ])
    expect(missing(shown(), lists, facts.today)).toBeNull()
    const sent = await send()
    expect(sent).toMatchObject({ as: "settle", input: { entry: { amount: 50, fills: card } } })
    expect(settleInput.safeParse(sent.input).success).toBe(true)
    expect(await held()).toEqual({ bank: 47_000_00, card: -400_00 })
  })

  it("is not asked about by something that lies ahead", () => {
    act(toCard, { do: "date", date: "2027-01-20" })
    typed(3_000_00)
    expect(asked()).toEqual([])
  })
})

it("one that was said to be something else can still be linked when it is opened", async () => {
  await openOn("2027-01-04")
  act(forHouse)
  typed(2_000_00)
  say(false)
  await send()
  await look()
  const { entry } = await app.entry({ id: now.id })
  if (entry === null) throw new Error("not stored")
  now = draftOf(entry)
  expect(asked()).toEqual([[rent.id, "no"]])
  say(true)
  await send()
  expect(await app.rows("settlements")).toHaveLength(1)
  expect((await held()).bank).toBe(48_000_00)
})

it("the salary arrives with its real amount", async () => {
  const salary = itemRow("Salary", {
    ...{ entryKind: "in", label: "income", amount: 80_000_00, isMainIncome: true },
    ...{ startsOn: "2026-12-31", categoryId: categoryOf("Salary").id },
    rule: { repeats: "month", every: 1, day: 31 },
  })
  await openOn("2027-01-04", "in", [salary])
  act({ do: "category", categoryId: categoryOf("Salary").id })
  typed(82_000_00)
  expect(asked()).toEqual([[salary.id, "yes"]])
  await send()
  expect(await app.rows("settlements")).toMatchObject([{ date: "2026-12-31", result: "paid" }])
})

describe("opened for a payment of a loan", () => {
  const loan = idOf("Bike loan")
  const last = itemRow("Bike loan", {
    ...{ entryKind: "move", label: "loan", amount: 2_000_00, toAccountId: loan, rateBps: 0 },
    ...{ startsOn: "2027-01-05", categoryId: null, rule: { repeats: "month", every: 1, day: 5 } },
  })
  const paid = (amount: number) => ({
    ...toEntry({
      ...newDraft({ id: idOf("before"), mode: "move", today: "2027-01-04" }, lists),
      ...{ accountId: bank, toAccountId: loan, keypad: keypadOf(amount) },
    }),
    notFor: [last.id],
  })
  /** ₹3,000 are owed, and ₹2,500 of it were paid by hand, so the date takes ₹500. */
  const openIt = async () => {
    await openOn("2027-01-06", "move", [last], {
      accounts: [accountRow("Bike loan", { position: 3, typeId: typeOf("Loan").id })],
      checks: [checkRow("Bike loan", -3_000_00)],
    })
    await app.settle({ itemId: last.id, date: "2027-01-05", result: "reopened" })
    await app.saveEntry(paid(2_500_00))
    await look()
    const item = facts.items.find((one) => one.item.id === last.id)?.item
    if (item === undefined) throw new Error("no item")
    const about = { due: "2027-01-05", date: facts.today, amount: 500_00 } as const
    now = draftToSettle(item, { id: idOf("new"), ...about }, facts)
    expect(asked()).toEqual([[last.id, "yes"]])
  }
  const correct = async (amount: number) => {
    await app.saveEntry({ ...paid(amount), version: 1 })
    await look()
  }

  it("follows what is owed now, until somebody types an amount", async () => {
    await openIt()
    await correct(2_800_00)
    expect(amountOf(shown().keypad).amount).toBe(200_00)
    expect(offers().match).toMatchObject({ amount: 200_00, isAlike: true })
    // Only of an amount that nobody typed the server has to be sure.
    expect(sendingOf(shown(), lists, facts)).toMatchObject({ input: { entry: { fills: last.id } } })
    typed(500_00)
    expect(amountOf(shown().keypad).amount).toBe(500_00)
    expect(sendingOf(shown(), lists, facts)).not.toHaveProperty("input.entry.fills")
  })

  it("is refused, and right the next time, when less was owed before it was sent", async () => {
    await openIt()
    await app.saveEntry({ ...paid(2_800_00), version: 1 })
    await expect(send()).rejects.toThrow("Something else is open by now.")
    await look()
    await send()
    const toLoan = (await app.rows("transactions")).filter((row) => row.toAccountId === loan)
    expect(toLoan.map(({ amount }) => amount)).toEqual([2_800_00, 200_00])
  })

  it("was paid in full where a check of the loan had it already", async () => {
    await openOn("2027-01-05", "move", [last], {
      accounts: [accountRow("Bike loan", { position: 3, typeId: typeOf("Loan").id })],
      checks: [checkRow("Bike loan", -500_00, { date: "2027-01-05" })],
    })
    const item = facts.items.find((one) => one.item.id === last.id)?.item
    if (item === undefined) throw new Error("no item")
    const about = { due: "2027-01-05", date: facts.today, amount: 500_00 } as const
    now = draftToSettle(item, { id: idOf("new"), ...about }, facts)
    expect(amountOf(shown().keypad).amount).toBe(500_00)
    act({ do: "beforeCheck", side: "to", is: true })
    expect(amountOf(shown().keypad).amount).toBe(2_000_00)
    await send()
    await look()
    expect(facts.accounts.find(({ account }) => account.id === loan)?.balance).toBe(-500_00)
    expect((await held()).bank).toBe(48_000_00)
  })

  it("leaves out the interest of the days after the one on which it was paid", async () => {
    await openOn("2027-01-09", "move", [{ ...last, rateBps: 12_00 }], {
      accounts: [accountRow("Bike loan", { position: 3, typeId: typeOf("Loan").id })],
      checks: [checkRow("Bike loan", -500_00, { date: "2026-12-05" })],
    })
    const item = facts.items.find((one) => one.item.id === last.id)?.item
    if (item === undefined) throw new Error("no item")
    const about = { due: "2027-01-05", date: "2027-01-05", amount: 505_00 } as const
    await app.settle({ itemId: last.id, date: "2027-01-05", result: "reopened" })
    await look()
    now = draftToSettle(item, { id: idOf("new"), ...about }, facts)
    expect(amountOf(shown().keypad).amount).toBe(505_00)
    act({ do: "date", date: "2027-01-04" })
    expect(amountOf(shown().keypad).amount).toBe(500_00)
    act({ do: "date", date: "2027-01-06" })
    expect(amountOf(shown().keypad).amount).toBe(505_00)
    act({ do: "date", date: "2027-01-04" })
    await send()
    await look()
    expect(facts.accounts.find(({ account }) => account.id === loan)?.balance).toBe(0)
  })

  it("saves nothing once nothing is owed", async () => {
    await openIt()
    await correct(3_000_00)
    expect(offers()).toMatchObject({ offers: [], match: null, answered: "cleared" })
    expect(effect()).toBe("Nothing is owed on this any more.")
    expect(() => sendingOf(shown(), lists, facts)).toThrow()
  })
})

it("offers no date of a loan that is cleared, as the server takes nothing for it", async () => {
  const loan = idOf("Bike loan")
  const payment = itemRow("Bike loan", {
    ...{ entryKind: "move", label: "loan", amount: 2_000_00, toAccountId: loan },
    ...{ startsOn: "2027-01-05", categoryId: null, rule: { repeats: "month", every: 1, day: 5 } },
  })
  const pay = async (owed: number) => {
    await openOn("2027-01-04", "move", [payment], {
      accounts: [accountRow("Bike loan", { position: 3, typeId: typeOf("Loan").id })],
      checks: [checkRow("Bike loan", -owed)],
    })
    act({ do: "account", accountId: bank }, { do: "to", accountId: loan })
    typed(2_000_00)
  }
  await pay(3_000_00)
  expect(asked()).toEqual([[payment.id, "yes"]])
  await send()
  await pay(0)
  expect(asked()).toEqual([])
  await send()
  expect(await app.rows("settlements")).toEqual([])
})

describe("opened for a date of an item", () => {
  /** Nothing in its name or category says what it is. */
  const pay = itemRow("Monthly pay", {
    ...{ entryKind: "in", label: "income", amount: 80_000_00, isMainIncome: true },
    ...{ startsOn: "2026-11-30", categoryId: null },
    rule: { repeats: "month", every: 1, day: 30 },
  })
  const openFor = async (due: DateKey) => {
    await openOn("2027-01-04", "in", [pay])
    const item = facts.items[0]?.item
    if (item === undefined) throw new Error("no item")
    now = draftToSettle(item, { id: idOf("new"), due, date: due, amount: item.amount }, facts)
  }

  it("settles that date, with another amount and on another day too", async () => {
    await openFor("2026-11-30")
    expect(amountOf(now.keypad).amount).toBe(80_000_00)
    act({ do: "category", categoryId: categoryOf("Salary").id }, { do: "date", date: "2027-01-03" })
    typed(12_000_00)
    expect(asked()).toEqual([[pay.id, "yes"]])
    await send()
    expect(await app.rows("settlements")).toMatchObject([{ date: "2026-11-30", result: "paid" }])
    expect((await held()).bank).toBe(62_000_00)
  })

  it("lets go of the amount when something else is bought, and when it is not this", async () => {
    await openFor("2026-12-30")
    const coffee = { note: "Coffee", categoryId: food, accountId: bank, amount: 150_00 }
    const again = { id: idOf("coffee"), ...coffee }
    act({ do: "mode", mode: "out" }, { do: "again", entry: again })
    expect(amountOf(shown().keypad).amount).toBe(150_00)
    act({ do: "mode", mode: "in" })
    expect(amountOf(shown().keypad).amount).toBe(150_00)
  })

  it("settles nothing once somebody says no, or makes something else of it", async () => {
    await openFor("2026-12-30")
    act({ do: "category", categoryId: categoryOf("Salary").id })
    say(false)
    expect(asked()).toEqual([[pay.id, "no"]])
    await openFor("2026-12-30")
    act({ do: "mode", mode: "out" }, { do: "category", categoryId: food })
    expect(asked()).toEqual([])
  })

  it.each([
    ["paid", "This was recorded already. You will find it under All entries."],
    ["skipped", "This one was skipped already."],
  ] as const)("is nothing any more once that date is %s", async (result, words) => {
    await openFor("2026-12-30")
    act({ do: "category", categoryId: categoryOf("Salary").id })
    await app.settle({ itemId: pay.id, date: "2026-12-30", result })
    await look()
    expect(offers()).toMatchObject({ offers: [], match: null, answered: result })
    expect(effect()).toBe(words)
    // It can still be something else.
    act({ do: "mode", mode: "out" }, { do: "category", categoryId: food })
    typed(100_00)
    expect(offers()).toMatchObject({ answered: null })
    expect(effect()).toMatch(/^Safe to spend/)
  })

  it("is nothing any more when it was settled so long ago that nobody lists it", async () => {
    const gift = itemRow("Gift", {
      ...{ entryKind: "in", label: "income", amount: 500_00, startsOn: "2026-12-25" },
      ...{ rule: { repeats: "once" }, categoryId: null },
    })
    await openOn("2027-02-26", "in", [gift])
    const item = facts.items[0]?.item
    if (item === undefined) throw new Error("no item")
    const about = { due: gift.startsOn, date: facts.today, amount: item.amount }
    now = draftToSettle(item, { id: idOf("new"), ...about }, facts)
    act({ do: "category", categoryId: categoryOf("Salary").id })
    expect(asked()).toEqual([[gift.id, "yes"]])
    await app.settle({ itemId: gift.id, date: gift.startsOn, result: "paid" })
    await look()
    expect(facts.items).toEqual([])
    expect(offers()).toMatchObject({ offers: [], match: null, answered: "gone" })
    expect(effect()).toBe("This is not open any more. Look for it under All entries.")
    // It must never go out as an entry of its own.
    expect(() => sendingOf(shown(), lists, facts)).toThrow()
  })

  it("does not call its own entry somebody else's", async () => {
    await openFor("2026-12-30")
    act({ do: "category", categoryId: categoryOf("Salary").id })
    await send()
    await look()
    expect(offers()).toMatchObject({ offers: [], match: null, answered: "stored" })
    expect(effect()).toBe("")
  })

  it("holds nothing that anybody would have to type again, until they write", async () => {
    await openFor("2026-12-30")
    expect(now.note).toBe("Monthly pay")
    expect(isWritten(now)).toBe(false)
    act({ do: "note", note: "Monthly pay, and the bonus" })
    expect(isWritten(now)).toBe(true)
  })
})
