import { describe, expect, it } from "vitest"
import {
  type Item,
  timelineContracts,
  type MoneySnapshot,
  waitKey,
} from "@/modules/timeline/domain"
import { type Account, moneyContracts } from "@/modules/money/domain"
import { addDays, type DateKey } from "@/shared/date"
import { formatAmount } from "@/shared/money"
import { bank, card, loan, savings, secondCard } from "../../../../tests/fixtures/money"
import {
  bill,
  holds,
  item,
  once,
  open,
  salary,
  snapshot,
} from "../../../../tests/fixtures/timeline"
import { decisionContracts, type PutOffInput } from "./contracts"
import { findCards } from "./find-cards"

const write = (amount: number) => formatAmount(amount, { sign: "₹", grouping: "indian" })
const cardsOn = (
  today: DateKey,
  facts: Parameters<typeof snapshot>[0],
  putOff: PutOffInput["cards"] = [],
) => findCards({ snapshot: snapshot({ ...facts, today }), putOff }, write)
const titles = (cards: ReturnType<typeof findCards>) => cards.map(({ title }) => title)

describe("income that should have come", () => {
  const facts = { items: open(salary()) }
  const key = "income:salary:2026-12-31"

  it("asks from the day it is due", () => {
    expect(cardsOn("2026-12-30", facts)).toEqual([])
    expect(cardsOn("2026-12-31", facts)).toEqual([
      {
        key,
        area: "money",
        due: "2026-12-31",
        title: "Salary is due today",
        text: "₹80,000 into Main bank. It counts once you say that it arrived.",
        yes: {
          label: "It arrived",
          opens: {
            ...{ sheet: "settle", item: salary(), amount: 80_000_00 },
            ...{ due: "2026-12-31", date: "2026-12-31" },
          },
        },
        no: {
          label: "Not yet",
          does: {
            contract: decisionContracts.putOff,
            input: { cards: [{ key, until: "2027-01-01", amount: null }] },
            said: "Asks again tomorrow",
            quiets: [key],
          },
        },
      },
    ])
    expect(titles(cardsOn("2027-01-01", facts))).toEqual(["Salary was due yesterday"])
  })

  it("fills in today once the account was checked after the due day", () => {
    const dayWith = (date: DateKey) => {
      const accounts = [holds(bank, 38_400_00, date)]
      const yes = cardsOn("2027-01-03", { ...facts, accounts })[0]?.yes
      return yes && "opens" in yes && yes.opens.sheet === "settle" ? yes.opens.date : null
    }
    expect(dayWith("2026-12-31")).toBe("2026-12-31")
    expect(dayWith("2027-01-01")).toBe("2027-01-03")
  })

  it("can be skipped from a week on", () => {
    const labelOn = (today: DateKey) => cardsOn(today, facts)[0]?.no.label
    expect(labelOn("2027-01-06")).toBe("Not yet")
    expect(cardsOn("2027-01-07", facts)[0]?.no).toEqual({
      label: "Skip this one",
      does: {
        contract: timelineContracts.settle,
        input: { itemId: "salary", date: "2026-12-31", result: "skipped" },
        said: "Salary skipped",
      },
    })
    expect(labelOn("2027-01-08")).toBe("Skip this one")
  })

  it("asks again on the day that was said, and not before", () => {
    const putOff = [{ key, until: "2027-01-02" as const, amount: null }]
    expect(cardsOn("2027-01-01", facts, putOff)).toEqual([])
    expect(cardsOn("2027-01-02", facts, putOff)).toHaveLength(1)
  })

  it("asks once for each date that came, and for each on its own", () => {
    expect(cardsOn("2027-01-31", facts).map((one) => one.key)).toEqual([
      key,
      "income:salary:2027-01-31",
    ])
  })

  it("asks too for what comes out of savings, and never for what somebody settled", () => {
    const out = once("2026-12-25", {
      ...{ entryKind: "move", accountId: "savings", toAccountId: "bank", name: "From savings" },
    })
    const accounts = [holds(bank, 10_000_00), holds(savings, 90_000_00)]
    expect(titles(cardsOn("2026-12-25", { accounts, items: open(out) }))).toEqual([
      "From savings is due today",
    ])
    const settled = {
      item: salary(),
      settlements: [
        { itemId: "salary", date: "2026-12-31", result: "skipped", transactionId: null } as const,
      ],
    }
    expect(cardsOn("2026-12-31", { items: [settled] })).toEqual([])
  })
})

describe("the bill of a card that is out", () => {
  const accounts = [holds(bank, 38_400_00), holds(card, -3_000_00)]
  const looked = bill()
  /** Worked out from the entries, as nobody has seen the statement. */
  const facts = {
    ...looked,
    looks: looked.looks.map((look) => ({
      ...look,
      date: "2026-12-01" as const,
      ofStatement: false,
    })),
  }

  it("asks from the day after the statement day whether it matches", () => {
    // The fixture draws the bills of the day, so the day before has none that has ended.
    expect(cardsOn("2026-12-20", { accounts, bills: [{ ...facts, bills: [] }] })).toEqual([])
    expect(cardsOn("2026-12-21", { accounts, bills: [facts] })).toEqual([
      {
        key: "statement:card:2026-12-20",
        area: "money",
        due: "2027-01-08",
        title: "Everyday card bill is ready",
        text: "₹3,000, due on 8 Jan. Does your statement say the same?",
        yes: {
          label: "It matches",
          does: {
            contract: moneyContracts.confirmStatement,
            input: {
              ...{ accountId: "card", statementDate: "2026-12-20" },
              ...{ amount: 3_000_00, nextBill: [], onlyFirst: true },
            },
            said: "Everyday card bill confirmed",
          },
        },
        no: {
          label: "Enter the amount",
          opens: {
            ...{ sheet: "statement", cardId: "card", statementDate: "2026-12-20" },
            amount: 3_000_00,
          },
        },
      },
    ])
    expect(cardsOn("2026-12-22", { accounts, bills: [facts] })).toHaveLength(1)
  })

  it("asks nothing once it was confirmed, for nothing to pay, or of a card that is closed", () => {
    expect(cardsOn("2026-12-25", { accounts, bills: [looked] })).toEqual([])
    const none = { ...facts, looks: facts.looks.map((look) => ({ ...look, owed: 0 })) }
    expect(cardsOn("2026-12-25", { accounts, bills: [none] })).toEqual([])
    const closed = [holds(bank, 38_400_00), { ...holds(card, 0), closed: true }]
    expect(cardsOn("2026-12-25", { accounts: closed, bills: [facts] })).toEqual([])
  })

  it("asks for each card on its own, the one that is due first at the top", () => {
    const online = {
      ...bill({ accountId: "second-card", statementDate: "2026-12-05", dueDate: "2026-12-25" }),
    }
    const second = {
      ...online,
      looks: online.looks.map((look) => ({
        ...look,
        date: "2026-12-01" as const,
        ofStatement: false,
      })),
    }
    const cards = cardsOn("2026-12-25", {
      accounts: [...accounts, holds(secondCard, -3_000_00)],
      bills: [facts, second],
    })
    expect(titles(cards)).toEqual(["Online card bill is ready", "Everyday card bill is ready"])
  })
})

describe("a bill that has not gone out", () => {
  const rent = (since: DateKey): Partial<MoneySnapshot> => ({
    items: [
      {
        item: once("2026-12-20", { id: "rent", name: "Rent" }),
        settlements: [
          { itemId: "rent", date: "2026-12-20", result: "reopened", transactionId: null },
        ],
      },
    ],
    waitsSince: { [waitKey("rent", "2026-12-20")]: since },
  })

  it("asks three days after somebody said so", () => {
    expect(cardsOn("2026-12-24", rent("2026-12-22"))).toEqual([])
    expect(cardsOn("2026-12-25", rent("2026-12-22"))).toEqual([
      {
        key: "waits:rent:2026-12-20",
        area: "money",
        due: "2026-12-20",
        title: "Rent is still waiting",
        text: "₹22,000 from Main bank, due 5 days ago. It is kept aside until it has gone out.",
        yes: {
          label: "It has gone out",
          opens: {
            sheet: "settle",
            item: once("2026-12-20", { id: "rent", name: "Rent" }),
            amount: 22_000_00,
            due: "2026-12-20",
            date: "2026-12-25",
          },
        },
        no: {
          label: "Not yet",
          does: {
            contract: decisionContracts.putOff,
            input: { cards: [{ key: "waits:rent:2026-12-20", until: "2026-12-28", amount: null }] },
            said: "Asks again in 3 days",
            quiets: ["waits:rent:2026-12-20"],
          },
        },
      },
    ])
    expect(cardsOn("2026-12-26", rent("2026-12-22"))).toHaveLength(1)
  })

  it("is not asked about before its day is three days ago, or when it was only just said", () => {
    expect(cardsOn("2026-12-22", rent("2026-12-01"))).toEqual([])
    expect(cardsOn("2026-12-23", rent("2026-12-01"))).toHaveLength(1)
    expect(cardsOn("2026-12-25", { ...rent("2026-12-22"), waitsSince: {} })).toEqual([])
  })

  describe("when the app cannot tell which bill of a card a payment is for", () => {
    // The bill of 10 December was taken as paid, so nobody but a person knows what this one paid.
    const own = { ...card, card: { ...card.card, statementDay: 1, dueDay: 10 } }
    const pay = once("2026-12-28", {
      ...{ id: "part", name: "Part of the bill", entryKind: "move", label: "move" },
      ...{ toAccountId: "card", amount: 1_000_00 },
    })
    const key = waitKey("part", pay.startsOn)
    const settled = { itemId: "part", date: pay.startsOn, transactionId: null }
    const facts = (since: DateKey | null, result: "reopened" | "paid" = "reopened") => ({
      accounts: [holds(bank, 20_000_00), holds(own, -3_000_00)],
      bills: [bill({ statementDate: "2026-12-01", dueDate: "2026-12-10" })],
      items: [{ item: pay, settlements: [{ ...settled, result }] }],
      waitsSince: { [key]: since },
    })

    it("asks at once, and in its place among the others", () => {
      expect(titles(cardsOn("2026-12-29", facts(null)))).toEqual([
        "Part of the bill is still waiting",
      ])
      const { items, ...others } = facts(null)
      const gift = (day: DateKey) =>
        once(day, { id: day, entryKind: "in", label: "income", name: `Gift ${day}` })
      const all = [...items, ...open(gift("2026-12-29"), gift("2026-12-27"))]
      expect(titles(cardsOn("2026-12-29", { ...others, items: all }))).toEqual([
        "Gift 2026-12-27 was due 2 days ago",
        "Part of the bill is still waiting",
        "Gift 2026-12-29 is due today",
      ])
    })

    it("does not come back on the day of an answer or of Not yet", () => {
      const [asked] = cardsOn("2026-12-29", facts(null))
      const no = asked?.no
      if (no === undefined || !("does" in no)) throw new Error("nothing to put off")
      const quiet = (no.does.input as PutOffInput).cards
      expect(cardsOn("2026-12-29", facts(null), quiet)).toEqual([])
      expect(cardsOn("2026-12-31", facts(null), quiet)).toEqual([])
      expect(cardsOn("2027-01-01", facts(null), quiet)).toHaveLength(1)

      expect(cardsOn("2026-12-29", facts(null, "paid"))).toEqual([])
      // Somebody took the payment back and said that it has not gone out yet.
      expect(cardsOn("2026-12-29", facts("2026-12-29"))).toEqual([])
      expect(cardsOn("2026-12-31", facts("2026-12-29"))).toEqual([])
      expect(cardsOn("2027-01-01", facts("2026-12-29"))).toHaveLength(1)
    })
  })

  it("is left to time as long as nobody said anything, and income has a card of its own", () => {
    const usual = open(item({ startsOn: "2026-12-05" }))
    const accounts = [holds(bank, 60_000_00)]
    expect(cardsOn("2026-12-20", { accounts, items: usual })).toEqual([])
    const [back] = rent("2026-12-22").items ?? []
    const pay = back && { ...back, item: { ...back.item, entryKind: "in" as const } }
    const { waitsSince } = rent("2026-12-22")
    expect(
      cardsOn("2026-12-25", { items: pay ? [pay] : [], ...(waitsSince && { waitsSince }) }).map(
        ({ key }) => key,
      ),
    ).toEqual(["income:rent:2026-12-20"])
  })

  it("asks for no more than is left of a loan, and for nothing once it is paid off", () => {
    const last = once("2026-12-20", {
      ...{ id: "bike", name: "Bike loan", label: "loan", amount: 2_000_00 },
      ...{ entryKind: "move", toAccountId: "loan" },
    })
    const facts = (owed: number) => ({
      accounts: [holds(bank, 38_400_00), holds(loan, -owed)],
      items: [
        {
          item: last,
          settlements: [
            {
              itemId: "bike",
              date: last.startsOn,
              result: "reopened",
              transactionId: null,
            } as const,
          ],
        },
      ],
      waitsSince: { [waitKey("bike", last.startsOn)]: "2026-12-20" as const },
    })
    const [found] = cardsOn("2026-12-25", facts(500_00))
    expect(found?.text).toMatch(/^₹500 from Main bank/)
    expect(found?.yes).toMatchObject({ opens: { sheet: "settle", amount: 500_00 } })
    expect(cardsOn("2026-12-25", facts(0))).toEqual([])
  })

  it("asks for the bill of a card three days after it was due, or after the answer", () => {
    const accounts = [holds(bank, 38_400_00), holds(card, -3_000_00)]
    const due = { statementDate: "2026-12-01", dueDate: "2026-12-15" } as const
    const late = { accounts, bills: [bill({ ...due, reopened: true })] }
    const since = (day: DateKey) => ({ waitsSince: { [waitKey("card", "2026-12-01")]: day } })
    expect(cardsOn("2026-12-19", { ...late, ...since("2026-12-17") })).toEqual([])
    const [found] = cardsOn("2026-12-20", { ...late, ...since("2026-12-17") })
    expect(found).toMatchObject({
      key: "waits:card:2026-12-01",
      title: "Everyday card bill is still waiting",
      text: "₹3,000 from Main bank, due 5 days ago. It is kept aside until it has gone out.",
      yes: {
        opens: {
          sheet: "pay-bill",
          cardId: "card",
          paidFromId: "bank",
          statementDate: "2026-12-01",
        },
      },
    })
    // Part of it was paid, so time does not settle the rest.
    const part = { accounts, bills: [bill({ ...due, paid: 1_000_00, paidOn: "2026-12-14" })] }
    expect(cardsOn("2026-12-17", part)).toEqual([])
    expect(cardsOn("2026-12-18", part)[0]?.text).toMatch(/^₹2,000 from Main bank, due 3 days ago/)
  })
})

it("puts what is due first at the top, whatever kind it is", () => {
  const facts = {
    items: [
      ...open(salary({ startsOn: "2026-12-24", rule: { repeats: "once" } })),
      {
        item: once("2026-12-10", { id: "gym", name: "Gym" }),
        settlements: [
          { itemId: "gym", date: "2026-12-10", result: "reopened", transactionId: null } as const,
        ],
      },
      ...open(once("2026-12-24", { id: "a", entryKind: "in", label: "income", name: "Gift" })),
    ],
    waitsSince: { [waitKey("gym", "2026-12-10")]: addDays("2026-12-10", 1) },
  }
  expect(titles(cardsOn("2026-12-25", facts))).toEqual([
    "Gym is still waiting",
    "Gift was due yesterday",
    "Salary was due yesterday",
  ])
})

describe("what is planned to pay somebody back", () => {
  const ravi: Account = { id: "ravi", name: "Ravi", holder: "person" }
  const due = "2026-12-28"
  const sides = {
    entryKind: "move",
    label: "move",
    accountId: "bank",
    toAccountId: "ravi",
  } as const
  const plan = once(due, {
    ...sides,
    id: "plan",
    name: "Pay Ravi back",
    amount: 3_000_00,
    since: 1,
  })
  /** `paid` came since, on these days. */
  const facts = (change: Partial<Item> = {}, paid: readonly DateKey[] = []) => {
    const item = { ...plan, ...change }
    const isIn = item.accountId === "ravi"
    return {
      accounts: [holds(bank, 38_400_00), holds(ravi, isIn ? 9_000_00 : -9_000_00)],
      items: open(item),
      plans: [{ ...item, since: 1, until: null }],
      payments: paid.map((on, nth) => ({
        ...{ ...sides, id: on, kind: "move" as const, amount: 100_00, since: nth + 2, on },
      })),
      details: { plan: { version: 4, tracksUse: false, cancelUrl: null, uses: [] } },
    }
  }
  const key = `plan:plan:to:ravi:${due}`

  it("asks from its day on, and opens the transfer with what is left", () => {
    expect(cardsOn("2026-12-27", facts())).toEqual([])
    expect(cardsOn(due, facts())).toMatchObject([
      {
        ...{ key, due, title: "Pay Ravi back is due today" },
        text: "₹3,000 from Main bank. It is kept aside until it has gone out.",
        yes: { label: "It has gone out", opens: { sheet: "pay-back", item: plan, date: due } },
        no: { label: "Not yet", does: { said: "Asks again in 3 days" } },
      },
    ])
  })

  it("is quiet for three days after Not yet, and then fills in that day", () => {
    const no = cardsOn(due, facts())[0]?.no
    const { cards } = no && "does" in no ? (no.does.input as PutOffInput) : { cards: [] }
    expect(cardsOn("2026-12-30", facts(), cards)).toEqual([])
    expect(cardsOn("2026-12-31", facts(), cards)).toMatchObject([
      { yes: { opens: { date: "2026-12-31" } }, no: { label: "Not yet" } },
    ])
  })

  it("asks at once when it goes to somebody else, or the other way", () => {
    const no = cardsOn(due, facts())[0]?.no
    const { cards } = no && "does" in no ? (no.does.input as PutOffInput) : { cards: [] }
    const meena: Account = { id: "meena", name: "Meena", holder: "person" }
    const toMeena = facts({ toAccountId: "meena", name: "Pay Meena back" })
    const accounts = [...toMeena.accounts, holds(meena, -9_000_00)]
    expect(cardsOn(due, { ...toMeena, accounts }, cards)).toHaveLength(1)
    expect(cardsOn(due, facts({ accountId: "ravi", toAccountId: "bank" }), cards)).toHaveLength(1)
    expect(cardsOn(due, facts({ amount: 2_000_00 }), cards)).toEqual([])
  })

  it("is quiet for three days after a part, but on its day it asks for the rest", () => {
    expect(cardsOn(due, facts({}, ["2026-12-27"]))).toHaveLength(1)
    expect(cardsOn("2026-12-31", facts({}, ["2026-12-27", "2026-12-29"]))).toEqual([])
    expect(cardsOn("2027-01-01", facts({}, ["2026-12-27", "2026-12-29"]))).toHaveLength(1)
  })

  it("asks whether a friend has paid, and can be skipped for good from a week on", () => {
    const back = { accountId: "ravi", toAccountId: "bank", name: "Ravi pays back" }
    expect(cardsOn(due, facts(back))).toMatchObject([
      {
        title: "Ravi pays back is due today",
        text: "₹3,000 into Main bank. It counts once you say that it arrived.",
        ...{ yes: { label: "It arrived" }, no: { label: "Not yet" } },
      },
    ])
    expect(cardsOn("2027-01-04", facts(back))[0]?.no).toEqual({
      label: "Skip this one",
      does: {
        ...{ contract: timelineContracts.endItem, input: { id: "plan", version: 4 } },
        said: "Ravi pays back skipped",
      },
    })
  })

  it("asks nothing once nothing is left", () => {
    expect(cardsOn(due, facts({ amount: 0 }))).toEqual([])
  })
})
