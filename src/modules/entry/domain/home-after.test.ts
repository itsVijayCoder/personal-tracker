import { beforeEach, describe, expect, it } from "vitest"
import type { EntryInput, MoneyLists } from "@/modules/money/domain"
import type { Home } from "@/modules/timeline/domain"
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
  askedOf,
  type Draft,
  type DraftAction,
  draftOf,
  entrySent,
  homeAfter,
  keypadOf,
  newDraft,
  reduceDraft,
  sendingOf,
} from "."
import { entryIn } from "./offers"

/*
 * What Home shows before the answer, held against what the server then says. Rent of ₹2,000 is due
 * on the 5th, the bill of ₹3,000 of the card on 8 January.
 */
const today = "2027-01-04"
const [bank, card] = [idOf("Main bank"), idOf("Everyday card")]
const [house, food] = [categoryOf("House").id, categoryOf("Food").id]

let app: MoneyApp
let lists: MoneyLists
let home: Home

const look = async () => {
  lists = await app.lists()
  home = await app.home()
}
beforeEach(async () => {
  app = await openMoney({
    accountTypes: startTypes,
    accounts: [
      accountRow("Main bank"),
      cardRow("Everyday card", { position: 1 }),
      accountRow("Savings", { position: 2, typeId: typeOf("Savings").id }),
    ],
    balanceChecks: [
      checkRow("Main bank", 50_000_00),
      checkRow("Everyday card", 0, { date: "2026-12-01" }),
      checkRow("Savings", 0),
    ],
    categories: startCategories,
    settings: [settingsRow({ payAccountId: bank, incomeAccountId: bank })],
    transactions: [
      entryRow("Shoes", { accountId: card, amount: 3_000_00, date: "2026-12-10" }),
      entryRow("Socks", { accountId: bank, categoryId: food, amount: 400_00, date: "2027-01-02" }),
    ],
    items: [
      itemRow("Rent", {
        ...{ amount: 2_000_00, categoryId: house, startsOn: "2027-01-05" },
        rule: { repeats: "month", every: 1, day: 5 },
      }),
    ],
  })
  app.clock.today = today
  app.clock.now = Date.parse(`${today}T12:00:00+05:30`)
  await app.assumeBills()
  await look()
})

/** Changes the draft, says what Home becomes, stores it and holds the two together. */
async function agrees(given: Draft, amount: number, ...actions: DraftAction[]) {
  const acted = actions.reduce((all, action) => reduceDraft(all, action, lists), given)
  const draft = { ...acted, keypad: keypadOf(amount) }
  const { match, paysBill } = askedOf(draft, home.snapshot)
  const after = entryIn(draft, home.snapshot)
  const promised = homeAfter(
    home,
    { before: draft.editing, after, match, paysBill, notFor: draft.notFor },
    lists,
  )
  const sent = sendingOf(draft, lists, home.snapshot)
  if (sent.as === "settle") await app.settle(sent.input)
  else await app.saveEntry(entrySent(sent as { as: "entry"; input: EntryInput }))
  await look()
  same(promised)
  return draft.id
}
const same = ({ snapshot, addedToday, glance }: Home) => {
  expect(addedToday).toEqual(home.addedToday)
  expect(glance).toEqual(home.glance)
  // Entries get their times and versions from the server.
  const { accounts, cards, everydayToday } = home.snapshot
  expect(snapshot.everydayToday).toEqual(everydayToday)
  expect(snapshot.accounts.map(({ balance }) => balance)).toEqual(
    accounts.map(({ balance }) => balance),
  )
  expect(snapshot.cards).toEqual(cards)
}
const fresh = (mode: Draft["mode"], name = "new") =>
  newDraft({ id: idOf(name), mode, today }, lists)
const stored = async (name: string) => {
  const { entry } = await app.entry({ id: idOf(name) })
  if (entry === null) throw new Error("not stored")
  return entry
}
const forFood: DraftAction = { do: "category", categoryId: food }

describe("Home once an entry is stored", () => {
  it("has the row, the money and the day of what was bought", async () => {
    await agrees(fresh("out"), 240_00, forFood)
    expect(home.addedToday).toMatchObject([{ title: "Food", tone: "out", amount: 240_00 }])
    expect(home.glance.money.days.at(-1)).toBe(240_00)
  })

  it("takes a refund from its day, and puts the latest first", async () => {
    await agrees(fresh("out"), 240_00, forFood)
    await agrees(fresh("back", "refund"), 100_00, forFood, { do: "date", date: "2027-01-02" })
    expect(home.addedToday.map(({ title }) => title)).toEqual(["Refund", "Food"])
    expect(home.glance.money.days.at(-3)).toBe(300_00)
  })

  it("does not call a transfer or a bill everyday spending", async () => {
    await agrees(fresh("move"), 500_00, { do: "to", accountId: idOf("Savings") })
    await agrees(fresh("out", "rent"), 2_000_00, { do: "category", categoryId: house })
    expect(home.glance.money.days.at(-1)).toBe(0)
    expect(home.snapshot.items[0]?.settlements).toHaveLength(1)
  })

  it("moves a changed entry to its new day and amount", async () => {
    await agrees(fresh("out"), 240_00, forFood)
    await agrees(draftOf(await stored("new")), 300_00, { do: "date", date: "2027-01-03" })
    expect(home.addedToday).toMatchObject([{ amount: 300_00 }])
    expect(home.glance.money.days.slice(-3)).toEqual([400_00, 300_00, 0])
  })

  it("does not say that a changed entry of another day was added today", async () => {
    await agrees(draftOf(await stored("Socks")), 350_00)
    expect(home.addedToday).toEqual([])
    expect(home.glance.money.days.at(-3)).toBe(350_00)
  })

  it("forgets one that is deleted", async () => {
    await agrees(fresh("out"), 240_00, forFood)
    const before = await stored("new")
    const promised = homeAfter(
      home,
      { before, after: null, match: null, paysBill: undefined, notFor: [] },
      lists,
    )
    await app.removeEntry({ id: before.id, version: before.version })
    await look()
    same(promised)
    expect(home.addedToday).toEqual([])
  })
})
