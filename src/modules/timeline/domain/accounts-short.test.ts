import { describe, expect, it } from "vitest"
import { bank, card, cash, loan, ravi, savings, secondBank } from "../../../../tests/fixtures/money"
import {
  type Given,
  bill,
  holds,
  once,
  open,
  salary,
  snapshot as facts,
  today,
} from "../../../../tests/fixtures/timeline"
import { accountsShort, mainIncomeOf } from "."

const short = (change: Given) => {
  const all = facts(change)
  return accountsShort({ ...all, mainIncome: mainIncomeOf(all.items, all.today) })
}
const rent = once("2026-12-29", { amount: 6_000_00 })
const fee = once("2026-12-30", { id: "fee", amount: 500_00 })

describe("one account short while another covers it", () => {
  it("says which, when, by how much, what to move and from where", () => {
    const accounts = [holds(bank, 5_000_00), holds(secondBank, 20_000_00)]
    expect(short({ accounts, items: open(rent, fee, salary()) })).toEqual([
      {
        accountId: "bank",
        date: "2026-12-29",
        amount: 1_000_00,
        toMove: 1_500_00,
        from: [{ accountId: "second", amount: 1_500_00 }],
      },
    ])
  })

  it("does not count on what a friend is to pay, on either side", () => {
    const back = (toAccountId: string) =>
      once("2026-12-26", {
        ...{ id: toAccountId, entryKind: "move", label: "move", accountId: "ravi", toAccountId },
        amount: 50_000_00,
      })
    const accounts = [holds(bank, 5_000_00), holds(secondBank, 2_000_00), holds(ravi, 90_000_00)]
    const found = short({ accounts, items: open(rent, back("bank"), back("second"), salary()) })
    expect(found).toMatchObject([
      { accountId: "bank", amount: 1_000_00, from: [{ accountId: "second", amount: 1_000_00 }] },
    ])
  })

  it("counts card bills on their due days, from the account that pays them", () => {
    const dueSoon = bill({ dueDate: "2026-12-28", amount: 7_000_00 })
    const accounts = [holds(bank, 5_000_00), holds(secondBank, 20_000_00), holds(card, -7_000_00)]
    expect(short({ accounts, bills: [dueSoon], items: open(salary()) })).toMatchObject([
      { accountId: "bank", date: "2026-12-28", amount: 2_000_00 },
    ])
    // Due after payday, the salary is there by then.
    expect(short({ accounts, bills: [bill()], items: open(salary()) })).toEqual([])
  })

  it("warns the account that pays the card now, also of a late bill that was made for another", () => {
    // The late bill is on the next one from 1 January, so it is the second bank that will pay it.
    const own = { ...card, card: { ...card.card, ...{ statementDay: 1, dueDay: 10 } } }
    const since = { ...own, card: { ...own.card, paidFromId: "second" } }
    const accounts = [holds(bank, 20_000_00), holds(secondBank, 2_500_00), holds(since, -3_000_00)]
    const late = { statementDate: "2026-12-01", dueDate: "2026-12-10", reopened: true } as const
    const items = open(salary({ startsOn: "2027-01-20" }))
    const found = short({ accounts, bills: [bill({ ...late, paidFromId: "bank" })], items })
    expect(found).toMatchObject([
      { accountId: "second", amount: 500_00, from: [{ accountId: "bank", amount: 500_00 }] },
    ])
  })

  it("is the same one however the items are stored, when two pay the last of a loan", () => {
    const pay = (accountId: string) =>
      once("2026-12-29", {
        id: accountId,
        entryKind: "move",
        accountId,
        toAccountId: "loan",
        amount: 1_000_00,
      })
    const accounts = [holds(bank, 700_00), holds(secondBank, 700_00), holds(loan, -1_000_00)]
    const items = [pay("bank"), pay("second"), salary()]
    for (const order of [items, items.toReversed()]) {
      expect(short({ accounts, items: open(...order) })).toMatchObject([{ accountId: "bank" }])
    }
  })

  it("follows a planned transfer on both sides, and the days in their order", () => {
    // The second bank passes ₹3,000 on, the card's bill leaves the day before.
    const pass = once("2026-12-29", {
      id: "pass",
      entryKind: "move",
      accountId: "second",
      toAccountId: "bank",
      amount: 3_000_00,
    })
    const bills = [bill({ dueDate: "2026-12-28", amount: 7_000_00 })]
    const accounts = [holds(bank, 9_000_00), holds(secondBank, 20_000_00), holds(card, -7_000_00)]
    const late = once("2026-12-30", { id: "late", amount: 1_500_00 })
    const items = open(pass, rent, late, salary())
    // 9,000 − 7,000, then + 3,000 − 6,000, then − 1,500.
    expect(short({ accounts, bills, items })).toEqual([
      {
        accountId: "bank",
        date: "2026-12-29",
        amount: 1_000_00,
        toMove: 2_500_00,
        from: [{ accountId: "second", amount: 2_500_00 }],
      },
    ])
  })

  it("is judged at the end of a day, whatever leaves or comes first on it", () => {
    const pass = once("2026-12-29", {
      id: "pass",
      entryKind: "move",
      accountId: "second",
      toAccountId: "bank",
      amount: 1_000_00,
    })
    const accounts = [holds(bank, 5_000_00), holds(secondBank, 20_000_00)]
    expect(short({ accounts, items: open(rent, pass, salary()) })).toEqual([])
    expect(short({ accounts, items: open(pass, rent, salary()) })).toEqual([])
  })

  it("takes the smallest sum that another account can spare", () => {
    const accounts = [holds(bank, 5_999_00), holds(secondBank, 1_00)]
    expect(short({ accounts, items: open(rent, salary()) })).toMatchObject([
      { amount: 1_00, from: [{ accountId: "second", amount: 1_00 }] },
    ])
  })

  it("is not said when all accounts together have too little", () => {
    const accounts = [holds(bank, 5_000_00), holds(secondBank, 999_99), holds(savings, 90_000_00)]
    expect(short({ accounts, items: open(rent, salary()) })).toEqual([])
  })

  it("takes from several accounts, the one with most to spare first, and nothing twice", () => {
    const wallet = { ...cash, id: "wallet", cash: false }
    const accounts = [
      holds(bank, 0),
      holds(secondBank, 4_000_00),
      holds(cash, 5_000_00),
      holds(wallet, 0),
    ]
    const items = open(
      rent,
      once("2026-12-30", { id: "pass", accountId: "wallet", amount: 2_500_00 }),
      salary(),
    )
    expect(short({ accounts, items })).toMatchObject([
      {
        accountId: "bank",
        from: [
          { accountId: "cash", amount: 5_000_00 },
          { accountId: "second", amount: 1_000_00 },
        ],
      },
      { accountId: "wallet", from: [{ accountId: "second", amount: 2_500_00 }] },
    ])
  })

  it("offers only what another account does not need itself before payday", () => {
    const accounts = [holds(bank, 5_000_00), holds(secondBank, 20_000_00)]
    const own = once("2026-12-30", { id: "own", accountId: "second", amount: 19_500_00 })
    expect(short({ accounts, items: open(rent, own, salary()) })).toEqual([])
  })

  it("does not count on money that nobody confirmed", () => {
    const accounts = [holds(bank, 5_000_00), holds(secondBank, 20_000_00)]
    const gift = once(today, { id: "gift", entryKind: "in", amount: 9_000_00 })
    expect(short({ accounts, items: open(rent, gift, salary()) })).toHaveLength(1)
  })

  it("leaves cash that is below zero to the question about a missed withdrawal", () => {
    const accounts = [holds(cash, -500_00), holds(secondBank, 20_000_00)]
    expect(short({ accounts, items: open(salary()) })).toEqual([])
    const tea = once("2026-12-27", { accountId: "cash", amount: 700_00 })
    const enough = [holds(cash, 500_00), holds(secondBank, 20_000_00)]
    expect(short({ accounts: enough, items: open(tea, salary()) })).toHaveLength(1)
  })
})
