import { beforeEach, describe, expect, it } from "vitest"
import { draftOf, effectText } from "../../src/modules/entry/domain"
import { type EntryInput, entryFrom } from "../../src/modules/money/domain"
import { safeToSpend, withEntry } from "../../src/modules/timeline/domain"
import { newId } from "../../src/shared/id"
import { formatAmount } from "../../src/shared/money"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  idOf,
  itemRow,
  personRow,
  startCategories,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import type { MoneyApp } from "../memory/money-app"
import { moneyWorlds } from "./money-worlds"

const [bank, card, loan, ravi] = ["Main bank", "Everyday card", "Bike loan", "Ravi"].map(idOf) as [
  string,
  string,
  string,
  string,
]
const newEntry = (change: Partial<EntryInput> = {}): EntryInput => ({
  id: newId(),
  version: 0,
  kind: "out",
  accountId: card,
  toAccountId: null,
  amount: 570_00,
  date: "2026-12-25",
  note: "",
  categoryId: categoryOf("Food").id,
  beforeCheck: false,
  toBeforeCheck: false,
  ...change,
})

const storedAt = (now: number) => ({ now, checksOf: () => [] })

describe.each(moneyWorlds)("the facts of the figures in %s", (_, open) => {
  let app: MoneyApp

  beforeEach(async () => {
    app = await open({
      accountTypes: startTypes,
      accounts: [
        accountRow("Main bank"),
        cardRow("Everyday card", { position: 1 }),
        accountRow("Bike loan", { position: 2, typeId: typeOf("Loan").id }),
        personRow("Ravi"),
        personRow("Meena"),
      ],
      balanceChecks: [
        checkRow("Main bank", 25_000_00),
        checkRow("Everyday card", -1_000_00),
        checkRow("Bike loan", -60_000_00),
        checkRow("Ravi", 0),
        checkRow("Meena", -3_000_00),
      ],
      categories: startCategories,
      items: [
        itemRow("Bike loan", {
          entryKind: "move",
          label: "loan",
          toAccountId: loan,
          rateBps: 1200,
        }),
        itemRow("Back to Meena", {
          ...{ entryKind: "move", label: "move", toAccountId: idOf("Meena"), amount: 3_000_00 },
          ...{ rule: { repeats: "once" }, startsOn: "2027-01-05" },
        }),
      ],
    })
  })

  it("hold every account as the lists show it, and the usual settings", async () => {
    await app.saveEntry(newEntry())
    const { today, accounts, settings } = await app.snapshot()
    const { accounts: own, people } = await app.lists()
    expect(today).toBe("2026-12-25")
    const listed = [...own, ...people].map(({ name, balance }) => [name, balance] as const)
    expect(new Map(accounts.map(({ account, balance }) => [account.name, balance]))).toEqual(
      new Map(listed),
    )
    expect(settings).toEqual({ cushion: 10_000_00, cardsPaidFrom: "now", monthStart: "payday" })
  })

  it.each<[string, Partial<EntryInput>]>([
    ["an expense by card", {}],
    ["an income", { kind: "in", accountId: bank, categoryId: categoryOf("Salary").id }],
    ["a refund", { kind: "back" }],
    ["a card payment", { kind: "move", accountId: bank, toAccountId: card, categoryId: null }],
    [
      "more for a loan",
      { kind: "move", accountId: bank, toAccountId: loan, categoryId: null, notFor: [loan] },
    ],
    ["a share", { kind: "move", accountId: card, toAccountId: ravi }],
    [
      "a part of what is planned to pay somebody back",
      { kind: "move", accountId: bank, toAccountId: idOf("Meena"), categoryId: null },
    ],
    [
      "all of it",
      {
        ...{ kind: "move", accountId: bank, toAccountId: idOf("Meena"), categoryId: null },
        amount: 3_000_00,
      },
    ],
  ])("become after %s what the screen said before it was saved", async (_kind, change) => {
    const input = newEntry(change)
    const said = withEntry(await app.snapshot(), {
      after: entryFrom(input, null, storedAt(Number.MAX_SAFE_INTEGER)),
    })
    await app.saveEntry(input)
    const now = await app.snapshot()
    const held = (all: typeof now) => all.accounts.map(({ balance }) => balance)
    expect(held(now)).toEqual(held(said))
    expect(safeToSpend(now).raw).toBe(safeToSpend(said).raw)
  })

  it("know an entry that is changed, so that it is not counted twice", async () => {
    const input = newEntry()
    await app.saveEntry(input)
    const seen = {
      ...entryFrom(input, null, storedAt(Date.UTC(2026, 11, 25, 9))),
      goalId: null,
      version: 1,
    }
    const say = {
      amount: (amount: number) => formatAmount(amount, { sign: "₹", grouping: "indian" }),
      day: (date: string) => date,
    }
    expect(effectText(await app.snapshot(), draftOf(seen), await app.lists(), say)).toBe(
      "Safe to spend stays the same.",
    )
  })
})
