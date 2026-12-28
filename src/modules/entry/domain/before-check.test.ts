import { describe, expect, it } from "vitest"
import { type Entry, entryFrom, type MoneyLists } from "@/modules/money/domain"
import { withEntry } from "@/modules/timeline/domain"
import { formatAmount } from "@/shared/money"
import { bank, cash, check, entry, ravi, savings } from "../../../../tests/fixtures/money"
import { snapshot, today } from "../../../../tests/fixtures/timeline"
import { askedAbout, type Draft, draftOf, effectText, toEntry } from "."

/** The bank and savings were checked today at 100, cash and Ravi yesterday. */
const facts = snapshot({
  accounts: [bank, savings, cash, ravi].map((account) => ({
    account,
    balance: 20_000_00,
    entries: [],
    closed: false,
    check: check({
      accountId: account.id,
      amount: 20_000_00,
      date: account === bank || account === savings ? today : "2026-12-24",
      checkedAt: 100,
    }),
  })),
})
const draft = (change: Partial<Draft> = {}, stored: Partial<Entry> = {}): Draft => ({
  ...draftOf({ ...entry({ categoryId: "food", date: today, ...stored }), version: 1 }),
  editing: null,
  ...change,
})
const editing = (stored: Partial<Entry>, change: Partial<Draft> = {}): Draft => {
  const seen = { ...entry({ categoryId: "food", date: today, ...stored }), version: 1 }
  return { ...draftOf(seen), ...change }
}
const asked = (one: Draft) =>
  askedAbout(one, facts, { accounts: [] }).map(({ side, account }) => [side, account.id])

describe("whether it is asked if a check held an entry already", () => {
  it("is for a new one on the day of the check, before an amount is typed", () => {
    expect(asked(draft())).toEqual([["from", "bank"]])
    expect(asked(draft({ keypad: { written: "" }, categoryId: null }))).toEqual([["from", "bank"]])
  })

  it("is of an account that was just added, whose balance is of today", () => {
    const wallet = (change: Partial<Draft>) =>
      askedAbout(draft({ accountId: "wallet", ...change }), facts, {
        accounts: [{ id: "wallet", name: "Travel wallet" }],
      })
    expect(wallet({})).toMatchObject([{ side: "from", account: { name: "Travel wallet" } }])
    expect(wallet({ date: "2026-12-24" })).toEqual([])
    // Somebody new has nothing open from before.
    expect(asked(draft({ payer: { personId: "meena" } }))).toEqual([["from", "bank"]])
  })

  it("is not when the account was checked on another day, or the entry is of another one", () => {
    expect(asked(draft({ accountId: "cash" }))).toEqual([])
    expect(asked(draft({ date: "2026-12-24" }))).toEqual([])
  })

  it("is for each side of a transfer by itself", () => {
    const move = (accountId: string, toAccountId: string) =>
      asked(draft({ mode: "move", accountId, toAccountId }))
    expect(move("bank", "savings")).toEqual([
      ["from", "bank"],
      ["to", "savings"],
    ])
    expect(move("cash", "savings")).toEqual([["to", "savings"]])
    expect(asked(draft({ payer: { personId: "ravi" } }))).toEqual([["from", "bank"]])
  })

  it("is not of one that is changed and was in the figure, until it goes elsewhere", () => {
    const old = { enteredAt: 50 }
    expect(asked(editing(old))).toEqual([])
    expect(asked(editing(old, { accountId: "savings" }))).toEqual([["from", "savings"]])
    // The bank still holds it, and only savings has to be asked about.
    const owed = { ...old, kind: "move", toAccountId: "cash", categoryId: null } as const
    expect(asked(editing(owed, { toAccountId: "savings" }))).toEqual([["to", "savings"]])
  })

  it("is of one that is changed and came after the check, so that it can be answered again", () => {
    expect(asked(editing({ enteredAt: 150, beforeCheck: true }))).toEqual([["from", "bank"]])
  })
})

describe("the sentence before it is saved", () => {
  const lists = { accounts: [], people: [], categories: [] } as unknown as MoneyLists
  const say = {
    amount: (amount: number) => formatAmount(amount, { sign: "₹", grouping: "indian" }),
    day: (date: string) => date,
  }
  const balances = (one: Draft) => {
    const known = {
      now: 200,
      checksOf: (id: string) =>
        facts.accounts.filter(({ account }) => account.id === id).map(({ check }) => check),
    }
    const after = { ...entryFrom(toEntry(one), one.editing, known), goalId: null }
    const change = { after, ...(one.editing && { before: one.editing }) }
    return withEntry(facts, change).accounts.map(({ balance }) => balance / 100)
  }

  it("agrees with what is stored, whatever is answered", () => {
    const old = editing({ enteredAt: 50, accountId: "savings" }, { accountId: "bank" })
    expect(balances(old)).toEqual([19_800, 20_000, 20_000, 20_000])
    expect(effectText(facts, old, lists, say)).toBe("Safe to spend: ₹29,800.")
    const held = { ...old, beforeCheck: true }
    expect(balances(held)).toEqual([20_000, 20_000, 20_000, 20_000])
    expect(effectText(facts, held, lists, say)).toBe("Safe to spend stays the same.")
  })
})
