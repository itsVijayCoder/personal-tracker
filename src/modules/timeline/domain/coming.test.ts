import { describe, expect, it } from "vitest"
import { bank, card, ravi, savings } from "../../../../tests/fixtures/money"
import {
  bill,
  type Given,
  holds,
  item,
  once,
  open,
  salary,
  snapshot,
  today,
} from "../../../../tests/fixtures/timeline"
import { ahead, comingIn, expectedIn } from "."

const coming = (given: Given, day?: number) => {
  const facts = snapshot(given)
  const { days } = ahead(facts)
  return comingIn(day === undefined ? days : days.slice(day, day + 1), facts)
}

const rent = item({ startsOn: "2027-01-05" })
const accounts = [holds(bank, 38_400_00), holds(card, -3_000_00), holds(savings, 0)]
const toSavings = once("2026-12-28", {
  ...{ id: "sip", name: "SIP", entryKind: "move", label: "move" },
  ...{ toAccountId: "savings", amount: 5_000_00 },
})

describe("what is coming", () => {
  it("is in the order of its days, with what it does to the money there is", () => {
    const items = open(salary(), rent, toSavings)
    expect(coming({ accounts, items, bills: [bill()] })).toMatchObject([
      { date: "2026-12-28", name: "SIP", amount: 5_000_00, tone: "out" },
      { date: "2026-12-31", name: "Salary", amount: 80_000_00, tone: "in" },
      { date: "2027-01-05", name: "Rent", amount: 22_000_00, tone: "out", waits: null },
      { date: "2027-01-08", name: "Everyday card bill", amount: 3_000_00, tone: "out" },
    ])
  })

  it("on one day is only what that day holds", () => {
    const items = open(salary(), rent, toSavings)
    expect(coming({ accounts, items }, 6).map(({ name }) => name)).toEqual(["Salary"])
    expect(coming({ accounts, items }, 5)).toEqual([])
  })

  it("keeps what was due and waits for a person, on its own day", () => {
    const late = salary({
      startsOn: "2026-12-20",
      endsOn: today,
      rule: { repeats: "month", every: 1, day: 20 },
    })
    const items = open(late, once("2026-12-23", { name: "Fee", amount: 100_00 }))
    const overdue = bill({ dueDate: "2026-12-24", reopened: true })
    expect(coming({ accounts, items, bills: [overdue] }, 0)).toMatchObject([
      { date: "2026-12-20", name: "Salary", waits: "in" },
      { date: "2026-12-23", name: "Fee", waits: "out" },
      { date: "2026-12-24", name: "Everyday card bill", waits: "move" },
    ])
    expect(coming({ accounts, items: open(once(today, { name: "Fee" })) }, 0)).toMatchObject([
      { name: "Fee", waits: null },
    ])
  })

  it("does not call money late that a friend is to pay on a day to come", () => {
    const back = once("2026-12-28", {
      ...{ name: "From Ravi", entryKind: "move", label: "move", amount: 800_00 },
      ...{ accountId: "ravi", toAccountId: "bank" },
    })
    const withRavi = [...accounts, holds(ravi, 800_00)]
    expect(coming({ accounts: withRavi, items: open(back) })).toMatchObject([
      { name: "From Ravi", tone: "in", waits: null },
    ])
  })

  it("does not call it spending when a card pays, or when money stays in reach", () => {
    const items = open(once("2026-12-28", { accountId: "card", amount: 649_00 }))
    expect(coming({ accounts, items }, 3)).toMatchObject([{ amount: 649_00, tone: "moved" }])
  })
})

describe("what is expected to come in", () => {
  it("is every income, also one for an account that is not counted, and nothing else", () => {
    const interest = once("2026-12-29", {
      ...{ id: "interest", name: "Interest", entryKind: "in", label: "income" },
      ...{ accountId: "savings", amount: 900_00 },
    })
    const back = once("2026-12-27", {
      ...{ id: "back", name: "From savings", entryKind: "move", label: "move" },
      ...{ accountId: "savings", toAccountId: "bank", amount: 5_000_00 },
    })
    const facts = snapshot({ accounts, items: open(salary(), rent, interest, back) })
    expect(expectedIn(ahead(facts).days)).toEqual([
      {
        id: "interest 2026-12-29",
        date: "2026-12-29",
        name: "Interest",
        amount: 900_00,
        isLate: false,
      },
      {
        id: "salary 2026-12-31",
        date: "2026-12-31",
        name: "Salary",
        amount: 80_000_00,
        isLate: false,
      },
    ])
  })

  it("keeps a salary that has not come", () => {
    const late = salary({
      startsOn: "2026-12-20",
      endsOn: today,
      rule: { repeats: "month", every: 1, day: 20 },
    })
    const facts = snapshot({ accounts, items: open(late) })
    expect(expectedIn(ahead(facts).days)).toMatchObject([{ date: "2026-12-20", isLate: true }])
  })
})
