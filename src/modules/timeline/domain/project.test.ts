import { describe, expect, it } from "vitest"
import { addDays, type DateKey } from "@/shared/date"
import {
  bank,
  card,
  cash,
  loan,
  ravi,
  savings,
  secondBank,
  secondCard,
} from "../../../../tests/fixtures/money"
import {
  type Given,
  bill,
  holds,
  item,
  once,
  open,
  salary,
  snapshot,
  today,
} from "../../../../tests/fixtures/timeline"
import { type Item, project } from "."

/** The balance at the end of some days. */
function balances(given: Given, ...dates: DateKey[]) {
  const days = project(snapshot(given), 60)
  return dates.map((date) => days.find((day) => day.date === date)?.balance)
}
/** The steps of the line: each day on which the balance is another than the day before. */
function steps(given: Given, days?: number) {
  const { accounts } = snapshot(given)
  let before = accounts
    .filter(({ account }) => account.holder === "me" && ["bank", "second"].includes(account.id))
    .reduce((sum, { balance }) => sum + balance, 0)
  return project(snapshot(given), days).flatMap(({ date, balance }) => {
    const change = balance - before
    before = balance
    return change === 0 ? [] : [[date, change]]
  })
}
const move = (
  startsOn: DateKey,
  from: string,
  to: string,
  amount: number,
  change?: Partial<Item>,
) => once(startsOn, { entryKind: "move", accountId: from, toAccountId: to, amount, ...change })

describe("the days ahead", () => {
  it("are today to day 30", () => {
    const days = project(snapshot())
    expect(days).toHaveLength(31)
    expect(days[0]).toMatchObject({ date: today, balance: 38_400_00 })
    expect(days[30]).toMatchObject({ date: "2027-01-24", balance: 38_400_00, movements: [] })
    expect(project(snapshot(), 5).at(-1)?.date).toBe("2026-12-30")
  })

  it("have a bill leave the account that it was made for, and the next one the present payer", () => {
    const fromSavings = { ...card, card: { ...card.card, paidFromId: "savings" } }
    const overdue = { statementDate: "2026-11-20", dueDate: "2026-12-08", reopened: true } as const
    const accounts = [holds(bank, 20_000_00), holds(fromSavings, -5_000_00)]
    expect(steps({ accounts, bills: [bill({ ...overdue, paidFromId: "bank" })] }, 40)).toEqual([
      [today, -3_000_00],
    ])
    const usual = [holds(bank, 20_000_00), holds(card, -5_000_00)]
    const ofSavings = bill({ ...overdue, paidFromId: "savings" })
    expect(steps({ accounts: usual, bills: [ofSavings] }, 40)).toEqual([["2027-01-08", -2_000_00]])
  })

  it("have a planned payment pay the bill that is still open on its day", () => {
    const own = { ...card, card: { ...card.card, statementDay: 1, dueDay: 10 } }
    const accounts = [holds(bank, 20_000_00), holds(own, -5_000_00)]
    const items = open(move("2026-12-28", "bank", "card", 1_000_00))
    const ofSavings = { statementDate: "2026-12-01", paidFromId: "savings" } as const
    const leaves = (change: Partial<Parameters<typeof bill>[0]>) =>
      steps({ accounts, items, bills: [bill({ ...ofSavings, ...change })] })
    // An overdue bill waits for a person, and one that was paid in part does too.
    const both = [
      ["2026-12-28", -1_000_00],
      ["2027-01-10", -2_000_00],
    ]
    expect(leaves({ dueDate: "2026-12-08", reopened: true })).toEqual(both)
    const partly = { amount: 3_500_00, paid: 500_00, paidOn: "2026-12-20" } as const
    expect(leaves({ dueDate: "2026-12-27", ...partly })).toEqual(both)
    // What is left of it goes on the next bill, which is taken as paid on the 10th.
    const late = open(move("2027-01-12", "savings", "card", 1_000_00))
    const ofBank = bill({ statementDate: "2026-12-01", dueDate: "2026-12-08", reopened: true })
    expect(steps({ accounts, items: late, bills: [ofBank] })).toEqual([
      [today, -3_000_00],
      ["2027-01-10", -2_000_00],
    ])
    // Any other is taken as paid on its day.
    expect(leaves({ dueDate: "2026-12-27" })).toEqual([
      ["2026-12-28", -1_000_00],
      ["2027-01-10", -1_000_00],
    ])
  })

  it("have a bill settled on its day, though something was paid before its statement", () => {
    const own = { ...card, card: { ...card.card, statementDay: 27, dueDay: 5 } }
    const accounts = [holds(bank, 2_500_00), holds(own, -3_000_00)]
    const items = open(
      move("2026-12-26", "bank", "card", 1_000_00),
      move("2027-01-06", "savings", "card", 1_000_00),
    )
    // The first makes the bill smaller. The second finds it paid, and what it was too much for is not.
    expect(steps({ accounts, items })).toEqual([
      ["2026-12-26", -1_000_00],
      ["2027-01-05", -2_000_00],
    ])
  })

  it("are the same the morning after a transfer that comes every month", () => {
    const own = { ...card, card: { ...card.card, statementDay: 20, dueDay: 10 } }
    const rule = { repeats: "month", every: 1, day: 15 } as const
    const at = (day: DateKey, startsOn: DateKey, held: number, owed: number) =>
      project(
        snapshot({
          today: day,
          accounts: [holds(bank, held, day), holds(own, -owed, day)],
          bills: [bill({ statementDate: "2027-01-20", dueDate: "2027-02-10", amount: 0 })],
          items: open(move(startsOn, "bank", "card", 1_000_00, { rule })),
        }),
      ).find(({ date }) => date === "2027-03-17")?.balance
    expect(at("2027-02-15", "2027-02-15", 20_000_00, 5_000_00)).toBe(14_000_00)
    expect(at("2027-02-16", "2027-03-15", 19_000_00, 4_000_00)).toBe(14_000_00)
  })

  it("have what is left of a bill wait on the next one, once a part of that was paid", () => {
    const own = { ...card, card: { ...card.card, statementDay: 1, dueDay: 10 } }
    const accounts = [holds(bank, 3_500_00), holds(own, -3_000_00)]
    const days = { statementDate: "2026-12-01", dueDate: "2026-12-08", reopened: true } as const
    const items = open(
      move("2027-01-05", "bank", "card", 1_000_00, { id: "first" }),
      move("2027-01-12", "bank", "card", 1_000_00, { id: "second" }),
    )
    // The bill of 1 January holds the ₹3,000, and is not settled on the 10th after the first part.
    expect(steps({ accounts, items, bills: [bill(days)] })).toEqual([
      [today, -1_000_00],
      ["2027-01-05", -1_000_00],
      ["2027-01-12", -1_000_00],
    ])
  })

  it("have a bill leave on its day, and an overdue one today", () => {
    expect(steps({ items: open(item({ startsOn: "2026-12-05" })) })).toEqual([
      [today, -22_000_00],
      ["2027-01-05", -22_000_00],
    ])
  })

  it("say what happens on each", () => {
    const days = project(snapshot({ items: open(item({ startsOn: "2026-12-05" })) }))
    expect(days[0]?.movements).toEqual([
      expect.objectContaining({ of: "item", due: "2026-12-05", on: today, amount: 22_000_00 }),
    ])
    expect(days[1]?.movements).toEqual([])
  })

  it("hold every account that counts, and no other", () => {
    const off = { ...cash, counts: false }
    const accounts = [
      holds(bank, 10_000_00),
      holds(secondBank, 5_000_00),
      holds(off, 900_00),
      holds(savings, 70_000_00),
      holds(ravi, 800_00),
      holds(card, -2_000_00),
    ]
    expect(balances({ accounts }, today)).toEqual([15_000_00])
  })

  it("change by what reaches or leaves the accounts that count together", () => {
    const accounts = [holds(bank, 10_000_00), holds(secondBank, 0), holds(savings, 0)]
    const items = open(
      move("2026-12-26", "bank", "second", 1_000_00),
      move("2026-12-27", "bank", "savings", 500_00),
      once("2026-12-28", { accountId: "savings", amount: 300_00 }),
    )
    expect(steps({ accounts, items })).toEqual([["2026-12-27", -500_00]])
  })
})

describe("money that comes in", () => {
  const accounts = [holds(bank, 0), holds(savings, 50_000_00), holds(ravi, 800_00)]
  const income = (startsOn: DateKey) => once(startsOn, { entryKind: "in", amount: 800_00 })

  it.each<[string, (startsOn: DateKey) => Item]>([
    ["income", income],
    ["a friend's repayment", (day) => move(day, "ravi", "bank", 800_00)],
    ["money out of savings", (day) => move(day, "savings", "bank", 800_00)],
  ])("%s is in when it is due in three days, and left out once it is due", (_, coming) => {
    expect(steps({ accounts, items: open(coming("2026-12-28")) })).toEqual([["2026-12-28", 800_00]])
    expect(steps({ accounts, items: open(coming(today)) })).toEqual([])
    expect(steps({ accounts, items: open(coming("2026-12-20")) })).toEqual([])
  })

  it("is drawn as a lighter line when it is due and nobody confirmed it", () => {
    const items = open(income("2026-12-20"), income("2026-12-28"))
    const lines = project(snapshot({ accounts, items })).map((day) => [
      day.balance,
      day.withAwaited,
    ])
    expect([lines[0], lines[2], lines[3]]).toEqual([
      [0, 800_00],
      [0, 800_00],
      [800_00, 1_600_00],
    ])
  })
})

describe("a loan payment on the horizon", () => {
  const accounts = [holds(bank, 50_000_00), holds(loan, -6_000_00)]
  const payment = item({
    entryKind: "move",
    label: "loan",
    toAccountId: "loan",
    amount: 5_000_00,
    startsOn: "2027-01-05",
  })

  it("is never more than what is owed on its day, with the interest until then", () => {
    // Checked today: 6,000 × 12% × 11 / 365 = 21.70 on 5 January, so 1,021.70 stay.
    // On 5 February 1% of that is 10.22.
    expect(steps({ accounts, items: open(payment) }, 90)).toEqual([
      ["2027-01-05", -5_000_00],
      ["2027-02-05", -1_031_92],
    ])
  })

  it("follows what else is planned for the loan before it", () => {
    const early = move("2026-12-28", "savings", "loan", 4_000_00)
    // 2,000 × 12% × 11 / 365 = 7.23. Interest is on what is owed just before the payment day.
    const items = open(payment, early)
    expect(steps({ accounts: [...accounts, holds(savings, 9_000_00)], items }, 90)).toEqual([
      ["2027-01-05", -2_007_23],
    ])
    const more = move("2026-12-28", "loan", "savings", 4_000_00)
    // 10,000 × 12% × 11 / 365 = 36.16: the last payment is on 5 March.
    // 5,036.16 + 50.36 − 5,000 = 86.52, and 0.87 on top.
    expect(
      steps({ accounts: [...accounts, holds(savings, 0)], items: open(payment, more) }, 90),
    ).toEqual([
      ["2027-01-05", -5_000_00],
      ["2027-02-05", -5_000_00],
      ["2027-03-05", -87_39],
    ])
  })
})

describe("card bills on the horizon", () => {
  const accounts = [holds(bank, 38_400_00), holds(card, -3_900_00), holds(savings, 9_000_00)]
  const video = once("2026-12-28", { accountId: "card", amount: 649_00 })
  const bills = [bill()]

  it("leave the bank on their due days, the next one with what was charged since", () => {
    // 900 are on the next bill, of 20 January, and so is the subscription.
    expect(steps({ accounts, bills, items: open(video) }, 60)).toEqual([
      ["2027-01-08", -3_000_00],
      ["2027-02-08", -1_549_00],
    ])
  })

  it("put a charge on the first bill that closes on its day or later", () => {
    const on = (day: DateKey) => open(once(day, { accountId: "card", amount: 100_00 }))
    const next = (day: DateKey) => steps({ accounts, bills, items: on(day) }, 80).slice(1)
    expect(next("2027-01-20")).toEqual([["2027-02-08", -1_000_00]])
    expect(next("2027-01-21")).toEqual([
      ["2027-02-08", -900_00],
      ["2027-03-08", -100_00],
    ])
  })

  it("are found also when two statements come within the thirty days", () => {
    const quick = { ...card, card: { ...card.card, statementDay: 25, dueDay: 26 } }
    const items = open(once("2027-01-10", { accountId: "card", amount: 100_00 }))
    expect(steps({ accounts: [holds(bank, 0), holds(quick, -900_00)], items }, 32)).toEqual([
      ["2026-12-26", -900_00],
      ["2027-01-26", -100_00],
    ])
  })

  it("count today when they are overdue", () => {
    const overdue = [bill({ dueDate: "2026-12-24", reopened: true })]
    expect(steps({ accounts, bills: overdue })).toEqual([[today, -3_000_00]])
  })

  it("belong to one card each", () => {
    const both = [...accounts, holds(secondCard, -700_00)]
    const second = bill({
      accountId: "second-card",
      statementDate: "2026-12-05",
      dueDate: today,
      amount: 700_00,
    })
    expect(steps({ accounts: both, bills: [...bills, second] })).toEqual([
      [today, -700_00],
      ["2027-01-08", -3_000_00],
    ])
  })

  it("ask nothing of the accounts that count when another one pays them", () => {
    const paidFromSavings = { ...card, card: { ...card.card, paidFromId: "savings" } }
    const other = [
      holds(bank, 38_400_00),
      holds(savings, 9_000_00),
      holds(paidFromSavings, -3_000_00),
    ]
    expect(steps({ accounts: other, bills }, 60)).toEqual([])
  })

  it("use up what a card has in credit before anything is due", () => {
    const credit = [holds(bank, 38_400_00), holds(card, 500_00)]
    expect(steps({ accounts: credit }, 60)).toEqual([])
    expect(steps({ accounts: credit, items: open(video) }, 60)).toEqual([["2027-02-08", -149_00]])
    const later = once("2027-01-25", { accountId: "card", amount: 600_00 })
    expect(steps({ accounts: credit, items: open(later) }, 80)).toEqual([["2027-03-08", -100_00]])
  })

  describe("and a planned transfer to the card", () => {
    const paid = (day: DateKey, amount: number, from = "bank") =>
      steps({ accounts, bills, items: open(move(day, from, "card", amount)) }, 60)

    it("takes the place of that much of its bill", () => {
      expect(paid("2026-12-28", 1_000_00)).toEqual([
        ["2026-12-28", -1_000_00],
        ["2027-01-08", -2_000_00],
        ["2027-02-08", -900_00],
      ])
      expect(paid("2027-01-08", 3_000_00)).toEqual([
        ["2027-01-08", -3_000_00],
        ["2027-02-08", -900_00],
      ])
    })

    it("from savings lowers the bill as well", () => {
      expect(paid("2026-12-28", 1_000_00, "savings")).toEqual([
        ["2027-01-08", -2_000_00],
        ["2027-02-08", -900_00],
      ])
    })

    it("goes on to the next bill with what is left of it", () => {
      expect(paid("2026-12-28", 3_500_00)).toEqual([
        ["2026-12-28", -3_500_00],
        ["2027-02-08", -400_00],
      ])
      // The first bill is paid by then.
      expect(paid("2027-01-15", 500_00)).toEqual([
        ["2027-01-08", -3_000_00],
        ["2027-01-15", -500_00],
        ["2027-02-08", -400_00],
      ])
    })
  })
})

describe("a salary", () => {
  it("raises the line on its day, once", () => {
    expect(steps({ items: open(salary()) })).toEqual([["2026-12-31", 80_000_00]])
    expect(addDays(today, 6)).toBe("2026-12-31")
  })
})
