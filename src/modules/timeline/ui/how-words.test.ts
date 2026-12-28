import { describe, expect, it } from "vitest"
import { formatAmount } from "@/shared/money"
import { bank, card, savings } from "../../../../tests/fixtures/money"
import {
  bill,
  type Given,
  holds,
  item,
  once,
  open,
  salary,
  snapshot,
} from "../../../../tests/fixtures/timeline"
import { safeToSpend } from "../domain"
import { howInWords } from "./how-words"

/* ₹38,400 in the bank and a cushion of ₹10,000, with payday on Thursday. */
const write = (amount: number) => formatAmount(amount, { sign: "₹", grouping: "indian" })
const untilPayday = { mainIncome: { payday: "2026-12-31", late: null } } as const
const next = { cushion: 10_000_00, cardsPaidFrom: "next", monthStart: "payday" } as const

/** What is said, after the rows were added up as somebody with a pencil would. */
const how = (given: Given) => {
  const facts = snapshot(given)
  const safe = safeToSpend(facts)
  const said = howInWords({ snapshot: facts, safe, write })
  expect(said.rows.reduce((sum, { amount }) => sum + amount, 0)).toBe(safe.amount)
  return {
    ...said,
    rows: said.rows.map(({ title, note, amount }) => [title, write(amount), note]),
  }
}

const withCard = [holds(bank, 38_400_00), holds(card, -3_400_00)]

describe("how the figure is worked out", () => {
  it("names each account, the bills up to the lowest day, each card and the cushion", () => {
    const tuesday = once("2026-12-29", { name: "Fee", amount: 8_000_00 })
    const accounts = [...withCard, holds(savings, 5_000_00)]
    const said = how({ ...untilPayday, accounts, bills: [bill()], items: open(tuesday, salary()) })
    expect(said).toEqual({
      about: "Until payday on Thursday.",
      note: "Card spending counts straight away, even though the bills come later.",
      rows: [
        ["Main bank", "₹38,400", undefined],
        ["Bills up to Tue, 29 Dec", "−₹8,000", undefined],
        ["Owed on Everyday card", "−₹3,400", undefined],
        ["Your cushion", "−₹10,000", undefined],
      ],
    })
  })

  it("counts what arrives before the lowest day", () => {
    const back = once("2026-12-26", { name: "Prize", entryKind: "in", amount: 500_00 })
    const fee = once("2026-12-28", { name: "Fee", amount: 8_000_00 })
    const { rows } = how({ ...untilPayday, items: open(back, fee) })
    expect(rows.slice(1, 3)).toEqual([
      ["Coming in up to Mon, 28 Dec", "₹500", undefined],
      ["Bills up to Mon, 28 Dec", "−₹8,000", undefined],
    ])
  })

  it("says what is still to be charged to a card", () => {
    const films = once("2026-12-27", { accountId: "card", amount: 649_00 })
    const { rows } = how({ ...untilPayday, accounts: withCard, items: open(films) })
    expect(rows[1]).toEqual([
      "Owed on Everyday card",
      "−₹4,049",
      "₹3,400 now, ₹649 planned for it before payday",
    ])
  })

  it("says what is planned to be paid on top of what is owed", () => {
    // The bill leaves on the 27th, so the payment of the next day pays only what came after it.
    const plan = {
      entryKind: "move",
      label: "move",
      toAccountId: "card",
      amount: 1_000_00,
    } as const
    const items = open(once("2026-12-28", plan))
    const bills = [bill({ dueDate: "2026-12-27" })]
    const { rows } = how({ ...untilPayday, accounts: withCard, bills, items })
    expect(rows[1]).toEqual([
      "Owed on Everyday card",
      "−₹4,000",
      "₹3,400 now, ₹600 planned for it before payday",
    ])
  })

  it("says what a card leaves for the next salary", () => {
    const given = { ...untilPayday, accounts: withCard, bills: [bill()], settings: next }
    const said = how(given)
    expect(said.note).toBe("Card bills due after payday are left for your next salary.")
    expect(said.rows[1]).toEqual([
      "Bill of Everyday card",
      "₹0",
      "₹3,400 is left for your next salary",
    ])
    const due = { ...given, bills: [bill({ dueDate: "2026-12-28" })] }
    expect(how(due).rows[1]).toEqual([
      "Bill of Everyday card",
      "−₹3,000",
      "₹400 is left for your next salary",
    ])
  })

  it("says what another account pays of a card, and does not leave it for the salary", () => {
    const fromSavings = { ...card, card: { ...card.card, paidFromId: "savings" } }
    const accounts = [holds(bank, 38_400_00), holds(fromSavings, -3_400_00), holds(savings, 0)]
    const ofBank = bill({ dueDate: "2026-12-28", paidFromId: "bank" })
    const given = { ...untilPayday, accounts, bills: [ofBank] }
    const said = "Savings pays ₹400 more, which is not part of this"
    expect(how(given).rows[1]).toEqual(["Owed on Everyday card", "−₹3,000", said])
    const row = ["Bill of Everyday card", "−₹3,000", said]
    expect(how({ ...given, settings: next }).rows[1]).toEqual(row)
  })

  it("takes off what the other one pays what is planned from here", () => {
    const fromSavings = { ...card, card: { ...card.card, paidFromId: "savings" } }
    const accounts = [holds(bank, 38_400_00), holds(fromSavings, -3_400_00), holds(savings, 0)]
    // By the 29th the bill has left the bank, so this pays ₹300 of the ₹400 that came after it.
    const plan = once("2026-12-29", {
      ...{ entryKind: "move", label: "move", toAccountId: "card", amount: 300_00 },
    })
    const bills = [bill({ dueDate: "2026-12-28", paidFromId: "bank" })]
    const given = { ...untilPayday, accounts, bills, items: open(plan) }
    const said = "Savings pays ₹100 more, which is not part of this"
    expect(how(given).rows[1]).toEqual(["Owed on Everyday card", "−₹3,300", said])
    const row = ["Bill of Everyday card", "−₹3,300", said]
    expect(how({ ...given, settings: next }).rows[1]).toEqual(row)
  })

  it("names a card that another account pays, and a payment that is planned", () => {
    const elsewhere = { ...card, card: { ...card.card, paidFromId: "savings" } }
    const accounts = [holds(bank, 38_400_00), holds(elsewhere, -3_400_00), holds(savings, 9_000_00)]
    expect(how({ ...untilPayday, accounts }).rows[1]).toEqual([
      "Everyday card",
      "₹0",
      "Savings pays it, which is not part of this",
    ])
    const planned = once("2026-12-28", {
      ...{ entryKind: "move", label: "move", toAccountId: "card", amount: 5_000_00 },
    })
    expect(how({ ...untilPayday, accounts: withCard, items: open(planned) }).rows[1]).toEqual([
      "Planned payment to Everyday card",
      "−₹5,000",
      undefined,
    ])
  })

  it("ends with what is missing when money is short", () => {
    const rent = item({ startsOn: "2026-12-29", rule: { repeats: "month", every: 1, day: 29 } })
    const accounts = [holds(bank, 30_000_00)]
    expect(how({ ...untilPayday, accounts, items: open(rent) }).rows.at(-1)).toEqual([
      "Missing on Tuesday",
      "₹2,000",
      undefined,
    ])
    const cards = [holds(bank, 12_000_00), holds(card, -3_000_00)]
    expect(how({ ...untilPayday, accounts: cards }).rows.at(-1)).toEqual([
      "Missing once your card is paid",
      "₹1,000",
      undefined,
    ])
  })

  it("says how far it goes without a payday, and while a salary is late", () => {
    expect(how({}).about).toBe("For the next 30 days.")
    expect(how({}).note).toBeUndefined()
    const pay = salary({
      ...{ name: "Pay from work", startsOn: "2026-12-20", endsOn: "2026-12-25" },
      rule: { repeats: "month", every: 1, day: 20 },
    })
    const late = { mainIncome: { payday: null, late: "2026-12-20" }, items: open(pay) } as const
    expect(how(late).about).toBe("For the next 7 days, as Pay from work is not in yet.")
  })

  it("leaves the cushion out when there is none", () => {
    const settings = { ...next, cushion: 0 }
    expect(how({ settings }).rows).toEqual([["Main bank", "₹38,400", undefined]])
  })
})
