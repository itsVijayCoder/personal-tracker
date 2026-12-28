import { describe, expect, it } from "vitest"
import { formatAmount } from "@/shared/money"
import { bank, card } from "../../../../tests/fixtures/money"
import {
  bill,
  type Given,
  holds,
  item,
  open,
  salary,
  snapshot,
} from "../../../../tests/fixtures/timeline"
import { ahead } from "../domain"
import { daysInWords, wordsFor } from "./home-words"

/* ₹38,400 in the bank less a cushion of ₹10,000, and payday on Thursday, in six days. */
const write = (amount: number) => formatAmount(amount, { sign: "₹", grouping: "indian" })
const untilPayday = {
  mainIncome: { payday: "2026-12-31", late: null },
  items: open(salary()),
} as const
const words = (given: Given, day = 0) => {
  const facts = snapshot(given)
  return wordsFor({ snapshot: facts, ahead: ahead(facts), day, write })
}

describe("the words at the figure", () => {
  it("say how much that is for each day until payday", () => {
    expect(words(untilPayday)).toEqual({
      above: "Safe to spend",
      amount: 28_400_00,
      below: "until payday, about ₹4,733 a day",
    })
  })

  it("say nothing of a day when there is less than a rupee for it", () => {
    const accounts = [holds(bank, 10_000_00)]
    expect(words({ ...untilPayday, accounts })).toMatchObject({
      amount: 0,
      below: "until payday",
    })
  })

  it("say how far it has to last without a payday", () => {
    expect(words({}).below).toBe("for the next 30 days, about ₹946 a day")
    const accounts = [holds(bank, 10_000_00)]
    expect(words({ accounts }).below).toBe("for the next 30 days")
  })

  it("say that a salary is late, by its name", () => {
    const pay = salary({
      ...{ name: "Pay from work", startsOn: "2026-12-20", endsOn: "2026-12-25" },
      rule: { repeats: "month", every: 1, day: 20 },
    })
    const late = { mainIncome: { payday: null, late: "2026-12-20" as const }, items: open(pay) }
    expect(words(late).below).toBe("Pay from work not in yet, covering the next 7 days")
  })

  it("say how much is missing, and when", () => {
    const rent = item({ startsOn: "2026-12-29", rule: { repeats: "month", every: 1, day: 29 } })
    const accounts = [holds(bank, 30_000_00)]
    const short = { ...untilPayday, accounts, items: open(salary(), rent) }
    expect(words(short)).toMatchObject({ amount: 0, below: "₹2,000 short on Tuesday" })
  })

  it("say that the cards are too much", () => {
    const accounts = [holds(bank, 12_000_00), holds(card, -3_000_00)]
    const short = { ...untilPayday, accounts, bills: [bill()] }
    expect(words(short).below).toBe("₹1,000 short once your card is paid")
  })

  it("keep hidden amounts hidden", () => {
    const facts = snapshot(untilPayday)
    const hide = () => "₹••••"
    const about = { snapshot: facts, ahead: ahead(facts), write: hide }
    expect(wordsFor({ ...about, day: 0 }).below).toBe("until payday, about ₹•••• a day")
    expect(daysInWords(about)[3]?.name).toBe("Monday 28 December, ₹••••")
  })
})

describe("the words of a day ahead", () => {
  it("count the days to payday", () => {
    expect(words(untilPayday, 3)).toEqual({
      above: "Monday 28 Dec",
      amount: 38_400_00,
      below: "balance that day, 3 days to payday",
    })
    expect(words(untilPayday, 5).below).toBe("balance that day, 1 day to payday")
    expect(words(untilPayday, 6).below).toBe("Payday")
    expect(words(untilPayday, 7).below).toBe("balance that day")
    expect(words({}, 3).below).toBe("balance that day")
  })

  it("are read out in full, with today as what is safe to spend", () => {
    const facts = snapshot(untilPayday)
    const names = daysInWords({ snapshot: facts, ahead: ahead(facts), write })
    expect(names[0]).toMatchObject({ name: "Today, ₹28,400 safe to spend", label: "Today" })
    expect(names[4]).toMatchObject({ name: "Tuesday 29 December, ₹38,400", label: undefined })
    expect(names[7]).toMatchObject({ name: "Friday 1 January, ₹1,18,400", label: "1 Jan" })
  })
})
