import { describe, expect, it } from "vitest"
import type { CardFacts } from "@/modules/money/domain"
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
import { type Item, project, safeToSpend } from "."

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

const noCushion = { cushion: 0, cardsPaidFrom: "now", monthStart: "payday" } as const

describe("the days ahead", () => {
  it("are today to day 30", () => {
    const days = project(snapshot())
    expect(days).toHaveLength(31)
    expect(days[0]).toMatchObject({ date: today, balance: 38_400_00 })
    expect(days[30]).toMatchObject({ date: "2027-01-24", balance: 38_400_00, movements: [] })
    expect(project(snapshot(), 5).at(-1)?.date).toBe("2026-12-30")
  })

  it("have a bill leave the account that it was made for, and the next one the present payer", () => {
    const own = { ...card, card: { ...card.card, statementDay: 1, dueDay: 10 } }
    const fromSavings = { ...own, card: { ...own.card, paidFromId: "savings" } }
    const late = { statementDate: "2026-12-01", dueDate: "2026-12-08", reopened: true } as const
    const accounts = [holds(bank, 20_000_00), holds(fromSavings, -5_000_00)]
    expect(steps({ accounts, bills: [bill({ ...late, paidFromId: "bank" })] }, 40)).toEqual([
      [today, -3_000_00],
    ])
    const usual = [holds(bank, 20_000_00), holds(own, -5_000_00)]
    const ofSavings = (change: object) =>
      steps({ accounts: usual, bills: [bill({ ...late, ...change, paidFromId: "savings" })] }, 40)
    expect(ofSavings({ dueDate: "2026-12-28", reopened: false })).toEqual([
      ["2027-01-10", -2_000_00],
    ])
    // Nobody pays the late one, so it is on the bill of 1 January, which the bank pays.
    expect(ofSavings({})).toEqual([["2027-01-10", -5_000_00]])
  })

  it("do not count on savings for a payment that waits for an answer first", () => {
    // The bill of 1 December was taken as paid on the 10th, so the app asks what the payment of the
    // 28th is for. Until somebody says, the next bill is taken in full.
    const own = { ...card, card: { ...card.card, statementDay: 1, dueDay: 10 } }
    const bills = [bill({ statementDate: "2026-12-01", dueDate: "2026-12-10" })]
    const accounts = [holds(bank, 20_000_00), holds(own, -2_000_00)]
    const from = (id: string) =>
      steps({ accounts, bills, items: open(move("2026-12-28", id, "card", 1_000_00)) })
    expect(from("savings")).toEqual([["2027-01-10", -2_000_00]])
    expect(from("bank")).toEqual([
      ["2026-12-28", -1_000_00],
      ["2027-01-10", -1_000_00],
    ])
  })

  it("do not count on savings for a bill of the bank after a payment that waits", () => {
    // The payment of the 28th covers all that is owed, but the app will ask what it was for. Until
    // somebody says, nobody knows whether savings pay the bill of 1 February, so it leaves in full.
    const own = { ...card, card: { ...card.card, statementDay: 1, dueDay: 10 } }
    const bills = [bill({ statementDate: "2026-12-01", dueDate: "2026-12-10" })]
    const accounts = [holds(bank, 20_000_00), holds(own, -2_000_00)]
    const items = open(
      move("2026-12-28", "bank", "card", 2_000_00, { id: "asked" }),
      once("2027-01-05", { id: "bought", accountId: "card", amount: 2_600_00 }),
      move("2027-02-09", "savings", "card", 100_00, { id: "theirs" }),
      move("2027-02-12", "bank", "card", 1_000_00, { id: "later" }),
    )
    expect(steps({ accounts, bills, items }, 60)).toEqual([
      ["2026-12-28", -2_000_00],
      ["2027-02-10", -2_600_00],
      ["2027-02-12", -1_000_00],
    ])
    // Nor is one of the bank a part payment, for which the rest would wait for the next one.
    const early = open(move("2027-02-05", "bank", "card", 1_000_00, { id: "early" }))
    expect(steps({ accounts, bills, items: [...items, ...early] }, 60)).toEqual([
      ["2026-12-28", -2_000_00],
      ["2027-02-05", -1_000_00],
      ["2027-02-10", -1_600_00],
      ["2027-02-12", -1_000_00],
    ])
  })

  it("have what is bought today on a late bill, after a look at the card today", () => {
    // Nothing was owed in the morning. By the evening it is what is left of the bill again.
    const own = { ...card, card: { ...card.card, statementDay: 1, dueDay: 10 } }
    const days = { statementDate: "2026-12-01", dueDate: "2026-12-10" } as const
    const cards: CardFacts[] = [
      {
        accountId: "card",
        bills: [{ ...days, endsOn: "2027-01-01", paidFromId: "bank", reopened: true, overAt: 0 }],
        tookBefore: [],
        looks: [
          { owed: 1_000_00, date: "2026-12-01", checkedAt: 1, ofStatement: false },
          { owed: 0, date: today, checkedAt: 2, ofStatement: false },
        ],
        days: [],
      },
    ]
    const accounts = [holds(bank, 20_000_00), holds(own, 0)]
    const items = open(once(today, { id: "bought", accountId: "card", amount: 1_000_00 }))
    const known = { ...snapshot({ accounts, items }), cards }
    const left = project(known, 20).map(({ balance }) => balance)
    expect(new Set(left)).toEqual(new Set([19_000_00]))
  })

  it("leave the rest of a bill of savings to the bank, also after a payment that waits", () => {
    // The payment of the 28th pays a part of the bill of savings, so savings are not assumed to pay
    // the rest: it is on the bill of 1 January, which the bank pays.
    const own = { ...card, card: { ...card.card, statementDay: 1, dueDay: 10 } }
    const late = {
      statementDate: "2026-12-01",
      dueDate: "2026-12-30",
      paidFromId: "savings",
    } as const
    const accounts = [holds(bank, 20_000_00), holds(own, -5_000_00)]
    const asked = move(today, "bank", "card", 1_000_00, { id: "asked" })
    const settled = {
      itemId: "asked",
      date: today,
      result: "reopened",
      transactionId: null,
    } as const
    const items = [
      { item: asked, settlements: [settled] },
      ...open(move("2026-12-28", "bank", "card", 1_000_00, { id: "second" })),
    ]
    expect(steps({ accounts, bills: [bill(late)], items })).toEqual([
      [today, -1_000_00],
      ["2026-12-28", -1_000_00],
      ["2027-01-10", -3_000_00],
    ])
    // A part that savings pay themselves does the same. Nobody counts on the part.
    const theirs = open(move("2026-12-28", "savings", "card", 1_000_00, { id: "second" }))
    const after = { accounts, bills: [bill(late)], items: [...items.slice(0, 1), ...theirs] }
    expect(steps(after)).toEqual([
      [today, -1_000_00],
      ["2027-01-10", -4_000_00],
    ])
  })

  it("have a bill taken in full after a payment that waits for an answer", () => {
    // Of the two payments the first is asked about, as December was taken as paid. So the bill leaves
    // on the 10th without waiting for the second, and no day shows more than there will be.
    const own = { ...card, card: { ...card.card, statementDay: 1, dueDay: 10 } }
    const bills = [bill({ statementDate: "2026-12-01", dueDate: "2026-12-10" })]
    const accounts = [holds(bank, 20_000_00), holds(own, -3_000_00)]
    const items = open(
      move("2027-01-05", "bank", "card", 1_000_00, { id: "first" }),
      move("2027-01-12", "bank", "card", 2_000_00, { id: "second" }),
    )
    const all = [
      ["2027-01-05", -1_000_00],
      ["2027-01-10", -2_000_00],
      ["2027-01-12", -2_000_00],
    ] as const
    expect(steps({ accounts, bills, items })).toEqual(all)
  })

  it("never let more leave for a late bill than there is to pay once the next one is due", () => {
    // ₹1,000 of the late ₹3,000 is asked about, and ₹1,000 more is paid before the next due day. So
    // only ₹1,000 is left for the bill, and it leaves today.
    const own = { ...card, card: { ...card.card, statementDay: 10, dueDay: 20 } }
    const accounts = [holds(bank, 9_000_00), holds(own, -3_000_00)]
    const looks = [
      { date: "2026-11-10", checkedAt: 0, ofStatement: true, owed: 1_000_00 },
      { date: "2026-12-10", checkedAt: 0, ofStatement: true, owed: 3_000_00 },
    ] as const
    const [older] = bill({ statementDate: "2026-11-10", dueDate: "2026-11-20" }).bills
    const late = bill({ statementDate: "2026-12-10", dueDate: "2026-12-20", reopened: true })
    const bills = [{ ...late, bills: [...(older ? [older] : []), ...late.bills], looks }]
    const items = open(
      move("2026-12-26", "bank", "card", 1_000_00, { id: "first" }),
      move("2027-01-15", "bank", "card", 1_000_00, { id: "second" }),
    )
    expect(steps({ accounts, bills, items }, 60)).toEqual([
      [today, -1_000_00],
      ["2026-12-26", -1_000_00],
      ["2027-01-15", -1_000_00],
    ])
  })

  it("have a planned payment pay the bill that is still open on its day", () => {
    const own = { ...card, card: { ...card.card, statementDay: 1, dueDay: 10 } }
    const accounts = [holds(bank, 20_000_00), holds(own, -5_000_00)]
    const items = open(move("2026-12-28", "bank", "card", 1_000_00))
    const ofSavings = { statementDate: "2026-12-01", paidFromId: "savings" } as const
    const leaves = (change: Partial<Parameters<typeof bill>[0]>) =>
      steps({ accounts, items, bills: [bill({ ...ofSavings, ...change })] })
    // An overdue bill waits for a person, and one that was paid in part does too. What is left of it
    // is on the next one, which the bank pays.
    const both = [
      ["2026-12-28", -1_000_00],
      ["2027-01-10", -4_000_00],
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

  it("have a payment for after the due day come on top of the bill", () => {
    // The bill of 27 December leaves on the 5th in full. By the 12th nothing of it is open.
    const own = { ...card, card: { ...card.card, statementDay: 27, dueDay: 5 } }
    const accounts = [holds(bank, 20_000_00), holds(own, -3_000_00)]
    const later = move("2027-01-12", "bank", "card", 1_000_00)
    const known = { accounts, settings: noCushion }
    const both = [
      ["2027-01-05", -3_000_00],
      ["2027-01-12", -1_000_00],
    ]
    expect(steps({ ...known, items: open(later) })).toEqual(both)
    expect(safeToSpend(snapshot({ ...known, items: open(later) })).raw).toBe(16_000_00)

    // ₹500 that is bought after the statement is part of what the payment of the 12th pays.
    const lunch = once("2026-12-28", { id: "lunch", accountId: "card", amount: 500_00 })
    expect(steps({ ...known, items: open(later, lunch) })).toEqual(both)
    expect(safeToSpend(snapshot({ ...known, items: open(later, lunch) })).raw).toBe(16_000_00)
  })

  it("have a late bill leave the account that pays the card by the next statement", () => {
    const own = { ...card, card: { ...card.card, statementDay: 1, dueDay: 10 } }
    const late = { statementDate: "2026-12-01", dueDate: "2026-12-10", reopened: true } as const
    const known = (payer: string, madeFor: string) => ({
      accounts: [
        holds(bank, 10_000_00),
        holds(savings, 0),
        holds({ ...own, card: { ...own.card, paidFromId: payer } }, -3_000_00),
      ],
      bills: [bill({ ...late, paidFromId: madeFor })],
      settings: noCushion,
    })
    const ofSavings = known("bank", "savings")
    expect(steps(ofSavings)).toEqual([["2027-01-10", -3_000_00]])
    expect(safeToSpend(snapshot(ofSavings)).raw).toBe(7_000_00)
    // Turned round, the bank is still asked for it.
    const ofBank = known("savings", "bank")
    expect(steps(ofBank)).toEqual([[today, -3_000_00]])
    expect(safeToSpend(snapshot(ofBank)).raw).toBe(7_000_00)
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
    ["money out of savings", (day) => move(day, "savings", "bank", 800_00)],
  ])("%s is in when it is due in three days, and left out once it is due", (_, coming) => {
    expect(steps({ accounts, items: open(coming("2026-12-28")) })).toEqual([["2026-12-28", 800_00]])
    expect(steps({ accounts, items: open(coming(today)) })).toEqual([])
    expect(steps({ accounts, items: open(coming("2026-12-20")) })).toEqual([])
  })

  it("from somebody who owes you is never in before it is confirmed, and drawn on its day", () => {
    const back = (day: DateKey) => ({ accounts, items: open(move(day, "ravi", "bank", 800_00)) })
    for (const day of ["2026-12-20", today, "2026-12-28"] as const) {
      expect(steps(back(day)), day).toEqual([])
    }
    const lines = project(snapshot(back("2026-12-28"))).map((day) => day.withAwaited)
    expect(lines.slice(0, 5)).toEqual([0, 0, 0, 800_00, 800_00])
    // What you are to pay back leaves on its day, as a bill does.
    const items = open(move("2026-12-28", "bank", "ravi", 800_00))
    expect(steps({ accounts, items })).toEqual([["2026-12-28", -800_00]])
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

  it("are paid by a planned payment, once the bill before had nothing on it", () => {
    // December is taken as paid, and January has nothing. So nothing has to be asked about February:
    // a payment on 1 February lowers it, one after it is a part of it, and the rest waits.
    const own = { ...card, card: { ...card.card, statementDay: 1, dueDay: 10 } }
    const bills = [bill({ statementDate: "2026-12-01", dueDate: "2026-12-28" })]
    const accounts = [holds(bank, 20_000_00), holds(own, -3_000_00)]
    const pays = (day: DateKey) =>
      once(day, { id: day, entryKind: "move", toAccountId: "card", amount: 100_00 })
    const items = open(
      once("2027-01-05", { accountId: "card", amount: 500_00 }),
      ...[pays("2027-02-01"), pays("2027-02-05"), pays("2027-02-12")],
    )
    expect(steps({ accounts, bills, items }, 60)).toEqual([
      ["2026-12-28", -3_000_00],
      ["2027-02-01", -100_00],
      ["2027-02-05", -100_00],
      ["2027-02-10", -200_00],
      ["2027-02-12", -100_00],
    ])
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
