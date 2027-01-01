import { describe, expect, it } from "vitest"
import type { DateKey } from "@/shared/date"
import { rupees } from "@/shared/money"
import { balanceOf, type Entry } from "@/modules/money/domain"
import {
  bank,
  card,
  cash,
  check,
  entry,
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
  snapshot as facts,
  today,
} from "../../../../tests/fixtures/timeline"
import {
  assumedPayments,
  type Item,
  mainIncomeOf,
  type MoneySettings,
  type SafeToSpend,
  safeToSpend,
  withEntry,
} from "."
import { plannedUntil } from "./movements"

/** A snapshot whose main income follows from its items. */
const given = (change: Given) => {
  const all = facts(change)
  return { ...all, mainIncome: mainIncomeOf(all.items, all.today) }
}
const next = { cushion: 10_000_00, cardsPaidFrom: "next", monthStart: "payday" } as const
const toCard = (from: string, amount: number, day: DateKey = "2026-12-28", id = "plan"): Item =>
  once(day, {
    id: `${id} ${from} ${day}`,
    entryKind: "move",
    accountId: from,
    toAccountId: "card",
    amount,
  })
const total = (amounts: readonly { amount: number }[]) =>
  amounts.reduce((sum, { amount }) => sum + amount, 0)

// ₹20,967 leave the bank before the salary of the 31st.
const bankBills = once("2026-12-29", { amount: 20_967_00 })
const video = once("2026-12-28", { id: "video", accountId: "card", amount: 649_00 })
const dueEarly = { ...card, card: { ...card.card, dueDay: 28 } }

describe("the worked example of the spec", () => {
  const owing = (account: typeof card, dueDate: DateKey): Given => ({
    accounts: [holds(bank, 38_400_00), holds(account, -3_000_00)],
    bills: [bill({ dueDate })],
    items: open(bankBills, salary(), video),
  })
  const nothing = { items: open(bankBills, salary()) }
  const afterPayday = owing(card, "2027-01-08")
  const beforePayday = owing(dueEarly, "2026-12-28")

  it.each<[string, Given, number, number, number]>([
    ["nothing owed, now", nothing, 0, 7_433_00, 1_238_00],
    ["nothing owed, next", { ...nothing, settings: next }, 0, 7_433_00, 1_238_00],
    ["₹3,000 owed, due after payday, now", afterPayday, 3_649_00, 3_784_00, 630_00],
    ["the same, due before payday, now", beforePayday, 3_649_00, 3_784_00, 630_00],
    ["due after payday, next", { ...afterPayday, settings: next }, 0, 7_433_00, 1_238_00],
    ["due before payday, next", { ...beforePayday, settings: next }, 3_000_00, 4_433_00, 738_00],
  ])("%s", (_, change, setAside, safe, perDay) => {
    const found = safeToSpend(given(change))
    expect(found.lowest).toEqual({ date: "2026-12-29", amount: 17_433_00 })
    expect(total(found.setAside)).toBe(setAside)
    expect(found).toMatchObject({
      amount: safe,
      raw: safe,
      perDay,
      cushion: 10_000_00,
      short: null,
    })
    expect(total(found.lines)).toBe(safe)
    expect(found.window.days).toBe(6)
  })
})

describe("₹20,000 in the bank, ₹5,000 rent today, ₹20,000 on day 3 and ₹8,000 on the card", () => {
  it.each<[string, typeof card, DateKey]>([
    ["before the income", dueEarly, "2026-12-26"],
    ["after it", dueEarly, "2026-12-29"],
    ["after payday", card, "2027-01-08"],
  ])("is ₹0, short by ₹3,000, with the bill due %s", (_, account, dueDate) => {
    const found = safeToSpend(
      given({
        accounts: [holds(bank, 20_000_00), holds(account, -8_000_00)],
        bills: [bill({ dueDate, amount: 8_000_00 })],
        items: open(
          once(today, { amount: 5_000_00 }),
          once("2026-12-28", { id: "gift", entryKind: "in", amount: 20_000_00 }),
          salary(),
        ),
      }),
    )
    expect(found).toMatchObject({ amount: 0, raw: -3_000_00, perDay: 0, leftToday: 0 })
    expect(found.lines.at(-1)).toEqual({ of: "short-by", amount: 3_000_00 })
    expect(total(found.lines)).toBe(0)
  })
})

describe("the lines of the sum", () => {
  it("name each account, what comes and goes up to the lowest day, each card and the cushion", () => {
    const found = safeToSpend(
      given({
        accounts: [
          holds(bank, 30_000_00),
          holds(secondBank, 8_400_00),
          holds({ ...cash, counts: false }, 500_00),
          holds(savings, 90_000_00),
          holds(card, -3_000_00),
          holds(secondCard, 0),
        ],
        items: open(
          once("2026-12-27", { id: "gift", entryKind: "in", amount: 1_000_00 }),
          once("2026-12-28", { amount: 20_000_00 }),
          once("2026-12-28", {
            id: "sip",
            entryKind: "move",
            toAccountId: "savings",
            amount: 900_00,
          }),
          once("2026-12-29", {
            id: "between",
            entryKind: "move",
            toAccountId: "second",
            amount: 400_00,
          }),
          once("2026-12-30", { id: "later", entryKind: "in", amount: 700_00 }),
          salary(),
        ),
      }),
    )
    expect(found.lowest).toEqual({ date: "2026-12-28", amount: 18_500_00 })
    expect(found.lines).toEqual([
      { of: "account", accountId: "bank", amount: 30_000_00 },
      { of: "account", accountId: "second", amount: 8_400_00 },
      { of: "income", amount: 1_000_00 },
      { of: "bills", amount: -20_900_00 },
      { of: "card", cardId: "card", amount: -3_000_00, note: "now" },
      { of: "cushion", amount: -10_000_00 },
    ])
    expect(found.amount).toBe(5_500_00)
  })

  it("still name a card that somebody else pays, and one that waits for the salary", () => {
    const fromSavings = { ...secondCard, card: { ...secondCard.card, paidFromId: "savings" } }
    const accounts = [
      holds(bank, 30_000_00),
      holds(savings, 0),
      holds(card, -900_00),
      holds(fromSavings, -700_00),
    ]
    const { setAside, amount } = safeToSpend(
      given({ accounts, settings: next, items: open(salary()) }),
    )
    expect(setAside).toEqual([
      { cardId: "card", amount: 0, note: "due" },
      { cardId: "second-card", amount: 0, note: "not-counted" },
    ])
    expect(amount).toBe(20_000_00)
  })
})

describe("what is left today, with six days and ₹7,433 safe", () => {
  // The figure falls by what was spent, and the share stays.
  const after = (spent: number, change: Given = {}) =>
    safeToSpend(
      given({
        accounts: [holds(bank, 38_400_00 - spent)],
        items: open(bankBills, salary()),
        everydayToday: { bank: spent },
        ...change,
      }),
    )

  it("is the share of the day before anything was spent", () => {
    expect(after(0)).toMatchObject({ leftToday: 1_238_00, perDay: 1_238_00, share: 1_238_00 })
  })

  it("is ₹998 after ₹240, and ₹262 over after ₹1,500", () => {
    expect(after(240_00)).toMatchObject({ leftToday: 998_00, share: 1_238_00 })
    expect(after(1_500_00)).toMatchObject({ leftToday: -262_00, share: 1_238_00 })
  })

  it("does not grow by overspending, once the figure is held at ₹0", () => {
    // 7,433 were safe, so the share stays 1,238 also when 9,000 are gone.
    expect(after(9_000_00)).toMatchObject({ amount: 0, leftToday: -7_762_00 })
  })

  it("adds back only what lowered the figure", () => {
    // ₹240 from an account that does not count: spent today, but the share is of what is safe.
    const other = { accounts: [holds(bank, 38_400_00)], everydayToday: { cash: 240_00 } }
    expect(after(0, other).leftToday).toBe(998_00)
  })

  it.each(["now", "next"] as const)("keeps the share when a refund is spent again, %s", (mode) => {
    // Six days, ₹20,000, and a bill of ₹3,000 due on the 28th. ₹600 came back on the card today.
    const settings = { ...next, cardsPaidFrom: mode }
    const refund = entry({ kind: "in", accountId: "card", amount: 600_00, date: today })
    const before = withEntry(
      given({
        accounts: [holds(bank, 20_000_00), holds(card, -3_000_00, "2026-12-24")],
        bills: [bill({ dueDate: "2026-12-28" })],
        ...{ settings, items: open(salary()) },
      }),
      { after: { ...refund, id: "refund" } },
    )
    expect(safeToSpend(before)).toMatchObject({ share: 1_266_00, leftToday: 1_266_00 })
    const lunch = entry({ accountId: "card", amount: 600_00, date: today })
    const after = withEntry(before, { after: { ...lunch, id: "lunch" } })
    expect(safeToSpend(after)).toMatchObject({ share: 1_266_00, leftToday: 666_00 })
  })

  it("has no share below zero", () => {
    const poor = { accounts: [holds(bank, 5_000_00)], everydayToday: { bank: 100_00 } }
    expect(after(0, poor)).toMatchObject({ leftToday: -100_00, share: 0 })
  })
})

describe("payments that are planned to a card, with money I have now", () => {
  const owed = (amount: number, ...plans: Item[]) =>
    safeToSpend(
      given({
        accounts: [holds(bank, 38_400_00), holds(savings, 9_000_00), holds(card, -amount)],
        items: open(salary(), ...plans),
      }),
    )
  const aside = (found: SafeToSpend) => found.setAside

  it("₹1,000 owed and ₹1,000 planned from the bank count once", () => {
    expect(owed(1_000_00).raw).toBe(27_400_00)
    expect(owed(1_000_00, toCard("bank", 1_000_00)).raw).toBe(27_400_00)
  })

  it("₹200 more from savings change nothing, and ₹200 more from the bank lower it by ₹200", () => {
    const plan = toCard("bank", 1_000_00)
    expect(owed(1_000_00, plan, toCard("savings", 200_00)).raw).toBe(27_400_00)
    expect(owed(1_000_00, plan, toCard("bank", 200_00, "2026-12-29")).raw).toBe(27_200_00)
  })

  it("₹1,000 owed and ₹1,500 planned set ₹1,500 aside", () => {
    const found = owed(1_000_00, toCard("bank", 1_500_00))
    expect(aside(found)).toEqual([{ cardId: "card", amount: 1_500_00, note: "planned" }])
    expect(found.raw).toBe(26_900_00)
  })

  it("only count inside the window", () => {
    expect(aside(owed(1_000_00, toCard("bank", 1_500_00, "2026-12-30")))[0]?.amount).toBe(1_500_00)
    expect(aside(owed(1_000_00, toCard("bank", 1_500_00, "2026-12-31")))[0]?.amount).toBe(1_000_00)
  })

  it("set aside ₹500 for a card whose usual payer does not count, unless that one pays", () => {
    const fromSavings = { ...card, card: { ...card.card, paidFromId: "savings" } }
    const plan = (from: string) =>
      safeToSpend(
        given({
          accounts: [holds(bank, 38_400_00), holds(savings, 0), holds(fromSavings, -2_000_00)],
          items: open(salary(), toCard(from, 500_00)),
        }),
      )
    expect(plan("bank")).toMatchObject({
      raw: 27_900_00,
      setAside: [{ cardId: "card", amount: 500_00, note: "planned" }],
    })
    expect(plan("savings")).toMatchObject({
      raw: 28_400_00,
      setAside: [{ cardId: "card", amount: 0, note: "not-counted" }],
    })
  })
})

describe("a bill that is out, of a card that another account pays since", () => {
  const own = { ...card, card: { ...card.card, statementDay: 1, dueDay: 10 } }
  const fromSavings = { ...own, card: { ...own.card, paidFromId: "savings" } }
  const late = { statementDate: "2026-12-01", dueDate: "2026-12-10", reopened: true } as const
  const goes = { ...late, dueDate: "2026-12-28", reopened: false } as const
  type Out = typeof late | typeof goes
  const found = (payer: typeof card, out: Out, paidFromId: string, settings: MoneySettings) => {
    const accounts = [holds(bank, 20_000_00), holds(savings, 9_000_00), holds(payer, -5_000_00)]
    return safeToSpend(given({ accounts, bills: [bill({ ...out, paidFromId })], settings }))
  }
  const now = { ...next, cardsPaidFrom: "now" } as const

  it.each([
    ["now", now, late],
    ["next", next, late],
    ["now", now, goes],
    ["next", next, goes],
  ] as const)("still takes the bill from its own payer, and no more (%s)", (_, settings, out) => {
    const { raw, setAside } = found(fromSavings, out, "bank", settings)
    expect(raw).toBe(7_000_00)
    const elsewhere = { accountId: "savings", amount: 2_000_00 }
    const kept = { cardId: "card", amount: 3_000_00, note: settings === now ? "now" : "due" }
    expect(setAside).toEqual([{ ...kept, elsewhere }])
  })

  it.each(["now", "next"] as const)(
    "leaves a bill to the savings that will pay it (%s)",
    (mode) => {
      const { raw, setAside } = found(own, goes, "savings", { ...next, cardsPaidFrom: mode })
      expect(raw).toBe(8_000_00)
      const elsewhere = { accountId: "savings", amount: 3_000_00 }
      const note = mode === "now" ? "now" : "due"
      expect(setAside).toEqual([{ cardId: "card", amount: 2_000_00, note, elsewhere }])
    },
  )

  it.each(["now", "next"] as const)(
    "counts one of savings that waits for a person (%s)",
    (mode) => {
      // On 1 January it goes on the next bill, and that one leaves the bank on the 10th.
      const { raw, setAside } = found(own, late, "savings", { ...next, cardsPaidFrom: mode })
      expect(raw).toBe(5_000_00)
      const note = mode === "now" ? "now" : "due"
      expect(setAside).toEqual([{ cardId: "card", amount: 5_000_00, note }])
    },
  )
})

describe("a planned payment to a card with two payers", () => {
  const fromSavings = { ...card, card: { ...card.card, paidFromId: "savings" } }
  const settingsOf = (mode: "now" | "next") => ({ ...next, cardsPaidFrom: mode })
  const both = ["now", "next"] as const
  /** ₹3,000 on a bill of one payer and ₹2,000 since of another, of which the next bill is due. */
  const found = (
    change: {
      billOf: "bank" | "savings"
      dueDate: DateKey
      mode: "now" | "next"
      paid?: number
      reopened?: boolean
    },
    ...plans: Item[]
  ) => {
    const { billOf, dueDate, mode, paid = 0, reopened = dueDate < today } = change
    const since = billOf === "bank" ? fromSavings : card
    const payer = { ...since, card: { ...since.card, statementDay: 1, dueDay: 10 } }
    const statementDate = "2026-12-01"
    const days = {
      statementDate,
      dueDate,
      reopened,
      paidOn: "2026-12-20",
    } as const
    const known = { ...days, paid, amount: 3_000_00 + paid, paidFromId: billOf }
    return safeToSpend(
      given({
        accounts: [holds(bank, 20_000_00), holds(savings, 9_000_00), holds(payer, -5_000_00)],
        bills: [bill(known)],
        settings: settingsOf(mode),
        items: open(...plans),
      }),
    )
  }

  const all = [today, "2026-12-26", "2027-01-05"] as const

  it.each(both)("is part of what a late bill of savings needs here, %s", (mode) => {
    const overdue = { billOf: "savings", dueDate: "2026-12-08", mode } as const
    expect(found(overdue).raw).toBe(5_000_00)
    for (const day of all) {
      for (const amount of [1_000_00, 4_000_00]) {
        expect(found(overdue, toCard("bank", amount, day))).toMatchObject({
          raw: 5_000_00,
          setAside: [{ cardId: "card", amount: 5_000_00 }],
        })
      }
    }
    expect(found(overdue, toCard("bank", 6_000_00, today))).toMatchObject({
      raw: 4_000_00,
      setAside: [{ cardId: "card", amount: 6_000_00, note: "planned" }],
    })
    // What savings are planned to pay of it helps only once it is there.
    expect(found(overdue, toCard("savings", 3_000_00, today)).raw).toBe(5_000_00)
  })

  it.each(both)(
    "leaves the rest of a bill of savings to the bank, once it pays a part, %s",
    (mode) => {
      // Theirs is due on the 27th and taken as paid from then on, unless somebody pays it by hand.
      const theirs = { billOf: "savings", dueDate: "2026-12-27", mode } as const
      expect(found(theirs).raw).toBe(8_000_00)
      expect(found(theirs, toCard("bank", 1_000_00, "2026-12-27")).raw).toBe(5_000_00)
      expect(found(theirs, toCard("bank", 1_000_00, "2026-12-28")).raw).toBe(8_000_00)
      // The same when savings pay a part themselves, and nothing when they pay all of it.
      expect(found(theirs, toCard("savings", 1_000_00, "2026-12-27")).raw).toBe(6_000_00)
      expect(found(theirs, toCard("savings", 3_000_00, "2026-12-27")).raw).toBe(8_000_00)
      // Once they have paid a part it waits, and their next payment helps only when it is there.
      const parts = [
        toCard("savings", 1_000_00, "2026-12-26"),
        toCard("savings", 2_000_00, "2026-12-27"),
      ]
      expect(found(theirs, ...parts).raw).toBe(6_000_00)
    },
  )

  it.each(both)("is for a late bill of the bank on any day, %s", (mode) => {
    const overdue = { billOf: "bank", dueDate: "2026-12-08", mode } as const
    for (const day of all) expect(found(overdue, toCard("bank", 1_000_00, day)).raw).toBe(7_000_00)
  })

  it.each(both)("finds a bill open after its day when it waits for a person, %s", (mode) => {
    // Time never settles one that was paid in part, or that is known not to have gone out.
    const plan = toCard("bank", 1_000_00, "2026-12-28")
    for (const why of [{ paid: 500_00 }, { reopened: true }]) {
      const waits = { dueDate: "2026-12-27", mode, ...why } as const
      expect(found({ ...waits, billOf: "bank" }, plan).raw).toBe(7_000_00)
      expect(found({ ...waits, billOf: "savings" }, plan).raw).toBe(5_000_00)
    }
    // The first of two payments does the same.
    const own = { billOf: "bank", dueDate: "2026-12-27", mode } as const
    const first = toCard("bank", 500_00, "2026-12-26")
    expect(found(own, first, plan).raw).toBe(7_000_00)
  })

  it.each(both)("comes on top of the own bill once that is paid, %s", (mode) => {
    const own = { billOf: "bank", dueDate: "2026-12-27", mode } as const
    expect(found(own).raw).toBe(7_000_00)
    expect(found(own, toCard("bank", 1_000_00, "2026-12-27")).raw).toBe(7_000_00)
    // By then the bill has left, so this pays what savings would have paid.
    expect(found(own, toCard("bank", 1_000_00, "2026-12-28")).raw).toBe(6_000_00)
  })
})

describe("a planned payment that finds its bill taken as paid", () => {
  // ₹3,000 on the bill that is due on the 28th, and a payment on the 30th.
  const own = { ...card, card: { ...card.card, statementDay: 1, dueDay: 10 } }
  const bills = [bill({ statementDate: "2026-12-01", dueDate: "2026-12-28" })]
  const found = (owed: number, mode: "now" | "next") =>
    safeToSpend(
      given({
        accounts: [holds(bank, 30_000_00), holds(own, -owed)],
        ...{ bills, settings: { ...next, cardsPaidFrom: mode } },
        items: open(salary(), toCard("bank", 1_000_00, "2026-12-30")),
      }),
    )

  it.each(["now", "next"] as const)("pays only what else is owed, and is set aside, %s", (mode) => {
    const aside = { raw: 16_000_00, setAside: [{ amount: 4_000_00 }] }
    expect(found(3_000_00, mode)).toMatchObject(aside)
    // Half of it pays what was bought since, and the other half is over.
    expect(found(3_500_00, mode)).toMatchObject(aside)
  })
})

describe("what is set aside for cards", () => {
  const withCards = (change: Given) =>
    safeToSpend(given({ items: open(salary()), ...change })).setAside

  it("is nothing for a card in credit, which adds nothing either", () => {
    const accounts = [holds(bank, 38_400_00), holds(card, 5_000_00)]
    expect(withCards({ accounts })).toEqual([])
    expect(safeToSpend(given({ accounts })).raw).toBe(28_400_00)
    // Its credit pays for what is due on it.
    expect(withCards({ accounts, items: open(video, salary()) })).toEqual([])
    const little = [holds(bank, 38_400_00), holds(card, 49_00)]
    expect(withCards({ accounts: little, items: open(video, salary()) })).toEqual([
      { cardId: "card", amount: 600_00, note: "now" },
    ])
  })

  it("counts items due on the card today, overdue and up to the last day, not on payday", () => {
    const accounts = [holds(bank, 38_400_00), holds(card, -100_00)]
    const on = (day: DateKey) => open(salary(), once(day, { accountId: "card", amount: 10_00 }))
    const amount = (day: DateKey) => withCards({ accounts, items: on(day) })[0]?.amount
    expect(
      ["2026-12-20", today, "2026-12-30", "2026-12-31"].map((day) => amount(day as DateKey)),
    ).toEqual([110_00, 110_00, 110_00, 100_00])
  })

  it("is what is left on the bills due in the window, when the salary pays the others", () => {
    const accounts = [holds(bank, 38_400_00), holds(dueEarly, -3_900_00)]
    const bills = [bill({ dueDate: "2026-12-28", paid: 1_000_00 })]
    expect(withCards({ accounts, bills, settings: next })).toEqual([
      { cardId: "card", amount: 2_000_00, note: "due" },
    ])
  })

  it("holds the bill that is still growing, when it is due in the window too", () => {
    // Closes on 27 December and leaves on the 28th. The subscription is on the bill after it.
    const quick = { ...card, card: { ...card.card, statementDay: 27, dueDay: 28 } }
    const accounts = [holds(bank, 38_400_00), holds(quick, -900_00)]
    expect(withCards({ accounts, items: open(salary(), video), settings: next })).toEqual([
      { cardId: "card", amount: 900_00, note: "due" },
    ])
  })

  it("ignores income that nobody confirmed and money that was only planned from a card", () => {
    const accounts = [holds(bank, 38_400_00), holds(card, -100_00)]
    const advance = once(today, { entryKind: "move", accountId: "card", toAccountId: "bank" })
    expect(withCards({ accounts, items: open(salary(), advance) })[0]?.amount).toBe(100_00)
    const cashback = once("2026-12-28", { entryKind: "in", accountId: "card", amount: 50_00 })
    expect(withCards({ accounts, items: open(salary(), cashback) })[0]?.amount).toBe(100_00)
    // Nor is money that was only planned from the card on the bill that is due before payday.
    const quick = { ...card, card: { ...card.card, statementDay: 26, dueDay: 28 } }
    const soon = { accounts: [holds(bank, 38_400_00), holds(quick, -100_00)], settings: next }
    expect(withCards({ ...soon, items: open(salary(), advance) })[0]?.amount).toBe(100_00)
  })
})

describe("money that a friend is to pay", () => {
  const accounts = [
    ...[holds(bank, 38_400_00), holds(card, -3_000_00), holds(ravi, 5_000_00)],
    holds(savings, 0),
  ]
  const without = given({ accounts, items: open(bankBills, salary()) })
  const from = (accountId: string, toAccountId: string) =>
    once("2026-12-27", {
      ...{ id: "friend", entryKind: "move", label: "move", amount: 2_000_00 },
      ...{ accountId, toAccountId },
    })

  it.each(["bank", "card", "savings"])("changes nothing before it is there, into %s", (into) => {
    const items = open(bankBills, salary(), from("ravi", into))
    for (const settings of [without.settings, next]) {
      const figure = safeToSpend(given({ accounts, items, settings }))
      expect(figure).toEqual(safeToSpend({ ...without, settings }))
    }
  })

  it("leaves like a bill when it is you who pays", () => {
    const items = open(bankBills, salary(), from("bank", "ravi"))
    const { amount } = safeToSpend(given({ accounts, items }))
    expect(amount).toBe(safeToSpend(without).amount - 2_000_00)
  })
})

describe("the lowest day", () => {
  const out = (day: DateKey, amount: number) => once(day, { id: `out ${day}`, amount })
  const comes = (day: DateKey, amount: number) =>
    once(day, { id: `in ${day}`, entryKind: "in", amount })
  const lowest = (...items: Item[]) =>
    safeToSpend(given({ items: open(...items, salary()) })).lowest

  it("is judged at its end, whatever leaves or comes first on it", () => {
    const [rent, gift] = [out("2026-12-28", 9_000_00), comes("2026-12-28", 6_000_00)]
    const evening = { date: "2026-12-28", amount: 35_400_00 }
    expect(lowest(rent, gift)).toEqual(evening)
    expect(lowest(gift, rent)).toEqual(evening)
  })

  it("is the first of two that are as low", () => {
    const again = [out("2026-12-26", 5_000_00), comes("2026-12-27", 5_000_00)]
    expect(lowest(...again, out("2026-12-28", 5_000_00)).date).toBe("2026-12-26")
  })
})

describe("the end of a day", () => {
  it("counts, whichever of the day's bills and income is stored first", () => {
    const rent = once("2026-12-28", { id: "a", amount: 20_000_00 })
    const gift = once("2026-12-28", { id: "b", entryKind: "in", amount: 5_000_00 })
    for (const items of [open(rent, gift, salary()), open(gift, rent, salary())]) {
      const { lowest } = safeToSpend(given({ items }))
      expect(lowest).toEqual({ date: "2026-12-28", amount: 23_400_00 })
    }
  })
})

describe("two payments that clear a loan on one day", () => {
  it("are taken from the accounts that count first, in whatever order they are stored", () => {
    const pay = (accountId: string, amount: number) =>
      once("2026-12-28", {
        id: accountId,
        entryKind: "move",
        accountId,
        toAccountId: "loan",
        amount,
      })
    const accounts = [holds(bank, 16_000_00), holds(savings, 900_00), holds(loan, -1_000_00)]
    const items = [pay("savings", 500_00), pay("bank", 1_000_00), salary()]
    for (const order of [items, items.toReversed()]) {
      expect(safeToSpend(given({ accounts, items: open(...order) })).raw).toBe(5_000_00)
    }
  })

  it("are taken from a card before an account that does not count, whatever their ids", () => {
    // The card's part of ₹800 has to be paid back, the ₹700 of the savings do not.
    const paid = (cardFirst: boolean) => {
      const [one, other] = cardFirst ? ["a", "b"] : ["b", "a"]
      const pay = (id: string, accountId: string, amount: number) =>
        once("2026-12-28", {
          ...{ id, seriesId: id, entryKind: "move", accountId, toAccountId: "loan", amount },
        })
      const accounts = [
        ...[holds(bank, 16_000_00), holds(savings, 9_000_00), holds(card, 0)],
        holds(loan, -1_000_00),
      ]
      const items = open(pay(one, "card", 800_00), pay(other, "savings", 700_00), salary())
      return safeToSpend(given({ accounts, items })).raw
    }
    expect(paid(true)).toBe(5_200_00)
    expect(paid(false)).toBe(5_200_00)
  })

  it("go by what they pay and not by the id of the item, which another amount changes", () => {
    const pay = (id: string, seriesId: string, amount: number) =>
      once("2026-12-28", {
        ...{ id, seriesId, entryKind: "move", accountId: "bank", toAccountId: "loan", amount },
        goalId: seriesId,
      })
    const accounts = [holds(bank, 16_000_00), holds(loan, -1_000_00)]
    const taken = (first: string, then: string) =>
      plannedUntil(
        given({
          accounts,
          items: open(pay(first, "one", 700_00), pay(then, "other", 800_00), salary()),
        }),
        "2026-12-28",
      ).flatMap(({ item, amount }) => (item.entryKind === "move" ? [[item.seriesId, amount]] : []))
    const all = [
      ["one", 700_00],
      ["other", 300_00],
    ]
    expect(taken("a", "b")).toEqual(all)
    expect(taken("b", "a")).toEqual(all)
  })

  it("find less owed once money has come in on the loan", () => {
    const pay = { entryKind: "move", toAccountId: "loan", amount: 5_000_00 } as const
    const back = { id: "back", accountId: "loan", entryKind: "in", amount: 300_00 } as const
    const items = open(once("2026-12-29", { id: "a", ...pay }), once("2026-12-28", back), salary())
    const accounts = [holds(bank, 16_000_00), holds(loan, -1_000_00)]
    expect(safeToSpend(given({ accounts, items })).raw).toBe(5_300_00)
  })

  it("are taken in the order of their days when one was due before today", () => {
    const pay = (accountId: string, due: DateKey) =>
      once(due, { id: accountId, entryKind: "move", accountId, toAccountId: "loan" })
    const lookedAt = (on: DateKey) => [
      ...[holds(bank, 16_000_00), holds(savings, 900_00), holds(loan, -1_000_00, on)],
    ]
    const accounts = lookedAt("2026-12-20")
    const items = open(
      { ...pay("savings", "2026-12-24"), amount: 400_00 },
      { ...pay("bank", "2026-12-25"), amount: 1_000_00 },
      salary(),
    )
    // The savings paid 400 yesterday, so 600 are left for the bank.
    expect(safeToSpend(given({ accounts, items })).raw).toBe(5_400_00)
    // Somebody who looked today has seen that already, and still 1,000 were owed.
    expect(safeToSpend(given({ accounts: lookedAt(today), items })).raw).toBe(5_000_00)
    expect(assumedPayments(given({ accounts, items }))).toMatchObject([{ amount: 400_00 }])
    // Said to be waiting, it can come after that of today, which then takes all.
    const about = { itemId: "savings", date: "2026-12-24", transactionId: null } as const
    const waits = items.map((state) => {
      const isIt = state.item.id === about.itemId
      return { ...state, settlements: isIt ? [{ ...about, result: "reopened" } as const] : [] }
    })
    expect(safeToSpend(given({ accounts, items: waits })).raw).toBe(5_000_00)
  })

  it("also pay what is added to the loan that day", () => {
    const pay = { entryKind: "move", toAccountId: "loan", amount: 5_000_00 } as const
    const fee = { id: "fee", accountId: "loan", amount: 300_00 }
    const items = open(once("2026-12-28", { id: "a", ...pay }), once("2026-12-28", fee), salary())
    const accounts = [holds(bank, 16_000_00), holds(loan, -1_000_00)]
    expect(safeToSpend(given({ accounts, items })).raw).toBe(4_700_00)
  })
})

describe("one card after another", () => {
  it("each holds its own bill, and one in credit pays for no other", () => {
    const accounts = [holds(bank, 38_400_00), holds(card, 800_00), holds(secondCard, -500_00)]
    const found = safeToSpend(given({ accounts, items: open(salary()) }))
    expect(found.setAside).toEqual([{ cardId: "second-card", amount: 500_00, note: "now" }])
  })
})

describe("a bill due today and paid today", () => {
  it("is counted once, in the figure and in what is left today", () => {
    const rent = item({ startsOn: today, rule: { repeats: "month", every: 1, day: 25 } })
    const items = open(rent, salary())
    const before = safeToSpend(given({ items, everydayToday: { bank: 240_00 } }))
    const paid = safeToSpend(
      given({
        accounts: [holds(bank, 16_400_00)],
        items: [
          {
            item: rent,
            settlements: [{ itemId: "rent", date: today, result: "paid", transactionId: "entry" }],
          },
          ...open(salary()),
        ],
        everydayToday: { bank: 240_00 },
      }),
    )
    expect(before.raw).toBe(6_400_00)
    expect(paid.raw).toBe(6_400_00)
    expect(paid.leftToday).toBe(before.leftToday)
    // 6,640 / 6 = 1,106.67
    expect(paid.leftToday).toBe(866_00)
  })
})

describe("the day of the salary", () => {
  const items = open(item({ startsOn: "2027-01-05" }), salary())
  const on = (day: DateKey, change: Given = {}) =>
    safeToSpend(given({ today: day, items, ...change }))

  it("moves the figure up once, when it is confirmed, by what came", () => {
    expect(on("2026-12-30").amount).toBe(28_400_00)
    // Due and not there: seven days, which hold the rent of the 5th.
    const waiting = on("2026-12-31")
    expect(waiting.window.covers).toBe("late-income")
    expect(waiting.amount).toBe(6_400_00)

    const settlements = [
      { itemId: "salary", date: "2026-12-31", result: "paid", transactionId: "entry" } as const,
    ]
    const confirmed = on("2026-12-31", {
      accounts: [holds(bank, 118_400_00)],
      items: [...items.slice(0, 1), { item: salary(), settlements }],
    })
    expect(confirmed.window.covers).toBe("until-payday")
    expect(confirmed.amount).toBe(waiting.amount + 80_000_00)
  })
})

describe("someone with no payday, no items, no cards and one account", () => {
  it("has thirty days and a sensible figure", () => {
    expect(safeToSpend(given({}))).toEqual({
      amount: 28_400_00,
      raw: 28_400_00,
      window: { from: today, to: "2027-01-23", days: 30, covers: "no-payday" },
      lowest: { date: today, amount: 38_400_00 },
      setAside: [],
      cushion: 10_000_00,
      // 28,400 / 30 = 946.67
      perDay: 946_00,
      share: 946_00,
      leftToday: 946_00,
      lines: [
        { of: "account", accountId: "bank", amount: 38_400_00 },
        { of: "cushion", amount: -10_000_00 },
      ],
      short: null,
    })
  })

  it("has ₹0 and not NaN with nothing at all", () => {
    const settings = { ...next, cushion: 0 }
    expect(safeToSpend(given({ accounts: [], settings }))).toMatchObject({
      amount: 0,
      raw: 0,
      perDay: 0,
      leftToday: 0,
      short: null,
    })
  })
})

describe("when money is short", () => {
  it("says on which day, when the balance alone is not enough", () => {
    const items = open(once("2026-12-29", { amount: rupees(30_000) }), salary())
    expect(safeToSpend(given({ items })).short).toEqual({
      amount: 1_600_00,
      date: "2026-12-29",
      because: "balance",
      cards: 0,
    })
  })

  it("says that it is the cards, when the balance alone would have been enough", () => {
    const accounts = [holds(bank, 12_000_00), holds(card, -1_000_00), holds(secondCard, -1_500_00)]
    expect(safeToSpend(given({ accounts, items: open(salary()) })).short).toEqual({
      amount: 500_00,
      date: today,
      because: "cards",
      cards: 2,
    })
  })

  it("names only the cards that need something, once the balance alone just keeps the cushion", () => {
    const accounts = [holds(bank, 10_000_00), holds(card, -500_00), holds(secondCard, -700_00)]
    const bills = [bill({ accountId: "second-card", dueDate: "2026-12-28", amount: 700_00 })]
    const found = safeToSpend(given({ accounts, bills, settings: next, items: open(salary()) }))
    // The everyday card waits for the salary.
    expect(found.setAside.map(({ amount }) => amount)).toEqual([0, 700_00])
    expect(found.short).toEqual({ amount: 700_00, date: today, because: "cards", cards: 1 })
  })

  it("leaves out an account that is closed, unless something is in it again", () => {
    const accountsIn = (held: number) =>
      safeToSpend(
        given({ accounts: [holds(bank, 20_000_00), { ...holds(cash, held), closed: true }] }),
      ).lines.filter(({ of }) => of === "account")
    expect(accountsIn(0)).toEqual([{ of: "account", accountId: "bank", amount: 20_000_00 }])
    expect(accountsIn(300_00)).toHaveLength(2)
  })

  it("is not short at exactly ₹0", () => {
    const found = safeToSpend(given({ accounts: [holds(bank, 10_000_00)] }))
    expect(found).toMatchObject({ amount: 0, raw: 0, short: null })
    expect(found.lines.at(-1)?.of).toBe("cushion")
  })
})

describe("a payment of a loan whose day has passed", () => {
  const checked: DateKey = "2026-08-01"
  const monthly = item({
    ...{ id: "pay", entryKind: "move", toAccountId: "loan", amount: 500_00 },
    ...{ startsOn: "2026-10-05", rule: { repeats: "month", every: 1, day: 5 } },
  })
  const free = { ...loan, loan: { rateBps: null, paymentDay: 5, since: null, earlier: [] } }
  /** What two dates take, when ₹1,000 was owed on the check and these entries came since. */
  const taken = (entries: readonly Entry[], owed = 1_000_00) => {
    const before = check({ accountId: "loan", amount: -owed, date: checked, checkedAt: 0 })
    const state = {
      ...{ account: free, check: before, entries, closed: false },
      balance: balanceOf(free, before, entries, today),
    }
    const accounts = [holds(bank, 38_400_00), state]
    return assumedPayments(facts({ accounts, items: open(monthly) })).map(
      ({ due, amount }) => [due, amount] as const,
    )
  }
  const paid = (date: DateKey, amount: number) =>
    entry({ id: `paid ${date}`, kind: "move", toAccountId: "loan", amount, date })
  const borrowed = (date: DateKey, amount: number) =>
    entry({
      ...{ id: `borrowed ${date}`, kind: "move", accountId: "loan", toAccountId: "bank" },
      ...{ amount, date },
    })

  it("takes no more than was owed from its day on", () => {
    expect(taken([])).toEqual([
      ["2026-10-05", 500_00],
      ["2026-11-05", 500_00],
    ])
    expect(taken([paid("2026-09-01", 1_000_00), borrowed("2026-10-20", 2_000_00)])).toEqual([
      ["2026-11-05", 500_00],
      ["2026-12-05", 500_00],
    ])
    // It was cleared after the first of these days, so nothing was missing then.
    expect(taken([paid("2026-10-10", 1_000_00), borrowed("2026-11-20", 300_00)])).toEqual([
      ["2026-12-05", 300_00],
    ])
  })

  it("counts what the dates before it take", () => {
    expect(taken([borrowed("2026-12-10", 2_000_00)], 700_00)).toEqual([
      ["2026-10-05", 500_00],
      ["2026-11-05", 200_00],
    ])
  })
})
