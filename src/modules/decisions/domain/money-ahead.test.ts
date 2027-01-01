import { describe, expect, it } from "vitest"
import {
  mondayOf,
  type MoneySnapshot,
  safeToSpend,
  type StoredItem,
  timelineContracts,
  type ItemDetails,
} from "@/modules/timeline/domain"
import { moneyContracts } from "@/modules/money/domain"
import { addDays, type DateKey } from "@/shared/date"
import { formatAmount } from "@/shared/money"
import {
  bank,
  card,
  cash,
  loan,
  savings,
  secondBank,
  secondLoan,
} from "../../../../tests/fixtures/money"
import {
  bill,
  type Given,
  holds,
  item,
  once,
  open,
  snapshot,
} from "../../../../tests/fixtures/timeline"
import type { DecisionCard } from "./card"
import { decisionContracts, type PutOffInput } from "./contracts"
import { findCards } from "./find-cards"

/* The cards that ask before anything has happened. Christmas Day 2026, with payday on the 31st. */

const write = (amount: number) => formatAmount(amount, { sign: "₹", grouping: "indian" })
type Quiet = PutOffInput["cards"]
const cardsOn = (today: DateKey, facts: Given, putOff: Quiet = []) =>
  findCards({ snapshot: snapshot({ ...facts, today }), putOff }, write)
const kinds = (cards: readonly DecisionCard[]) => cards.map(({ key }) => key.split(":", 1)[0])
/** What an answer would store that only makes cards quiet. */
const quietAfter = (found: DecisionCard | undefined, side: "yes" | "no"): Quiet => {
  const choice = found?.[side]
  if (choice === undefined || !("does" in choice)) throw new Error("it stores nothing")
  expect(choice.does.contract).toBe(decisionContracts.putOff)
  return (choice.does.input as PutOffInput).cards
}
const withPayday = (payday: DateKey | null, late: DateKey | null = null) => ({
  mainIncome: { payday, late },
})
const payday = withPayday("2026-12-31")
const rent = (amount: number, on: DateKey = "2026-12-29", change: object = {}) =>
  once(on, { amount, ...change })

describe("one account short, with enough elsewhere", () => {
  /** ₹5,000 here, ₹30,000 there, and a bill of ₹9,000 for the first one. */
  const facts = (amount = 9_000_00, on: DateKey = "2026-12-29") => ({
    ...payday,
    accounts: [holds(bank, 5_000_00), holds(secondBank, 30_000_00)],
    items: open(rent(amount, on)),
  })
  it("says by how much and when, and where the money is", () => {
    expect(cardsOn("2026-12-25", facts())).toEqual([
      {
        key: "short:bank:2026-12-31",
        area: "money",
        due: "2026-12-29",
        title: "Main bank runs short on Tuesday",
        text: "₹4,000 will be missing. You have it in Second bank.",
        yes: {
          label: "Move money",
          opens: { sheet: "move", fromId: "second", toId: "bank", amount: 4_000_00 },
        },
        no: {
          label: "Got it",
          does: {
            contract: decisionContracts.putOff,
            input: {
              cards: [{ key: "short:bank:2026-12-31", until: "2026-12-31", amount: 4_000_00 }],
            },
            said: "Quiet unless it grows",
            quiets: ["short:bank:2026-12-31"],
          },
        },
      },
    ])
  })
  it("asks only for a day before payday", () => {
    expect(kinds(cardsOn("2026-12-25", facts(9_000_00, "2026-12-30")))).toEqual(["short"])
    expect(kinds(cardsOn("2026-12-25", facts(9_000_00, "2026-12-31")))).toEqual([])
    expect(kinds(cardsOn("2026-12-25", facts(9_000_00, "2027-01-01")))).toEqual([])
  })
  it("asks for nothing while there is just enough", () => {
    expect(kinds(cardsOn("2026-12-25", facts(5_000_00)))).toEqual([])
    expect(kinds(cardsOn("2026-12-25", facts(5_000_01)))).toEqual(["short"])
  })
  it("says it on the day itself, and what is missing in all until payday", () => {
    const accounts = [holds(bank, -1_000_00), holds(secondBank, 30_000_00)]
    const [found] = cardsOn("2026-12-25", { ...facts(3_000_00), accounts })
    expect(found?.title).toBe("Main bank is short today")
    expect(found?.text).toBe(
      "₹1,000 is missing, and ₹4,000 in all before payday. You have it in Second bank.",
    )
    expect(found?.yes).toMatchObject({ opens: { amount: 4_000_00 } })
  })
  it("fills in what the first of several can give, and names them all", () => {
    const [found] = cardsOn("2026-12-25", {
      ...facts(34_000_00),
      accounts: [holds(bank, 5_000_00), holds(secondBank, 25_000_00), holds(cash, 6_000_00)],
    })
    expect(found?.text).toContain("You have it in Second bank and Cash.")
    expect(found?.yes).toMatchObject({
      opens: { fromId: "second", toId: "bank", amount: 25_000_00 },
    })
  })
  it("is quiet after Got it until a paisa more is missing", () => {
    const quiet = quietAfter(cardsOn("2026-12-25", facts())[0], "no")
    expect(cardsOn("2026-12-25", facts(), quiet)).toEqual([])
    expect(cardsOn("2026-12-25", facts(8_000_00), quiet)).toEqual([])
    expect(kinds(cardsOn("2026-12-25", facts(9_000_01), quiet))).toEqual(["short"])
    expect(kinds(cardsOn("2026-12-25", facts(9_100_00), quiet))).toEqual(["short"])
  })
  it("asks anew before the next payday", () => {
    const quiet = quietAfter(cardsOn("2026-12-25", facts())[0], "no")
    const next = { ...facts(9_000_00, "2027-01-02"), ...withPayday("2027-01-31") }
    expect(kinds(cardsOn("2026-12-31", next, quiet))).toEqual(["short"])
  })
  it("asks for each account that is short on its own", () => {
    const second = rent(2_000_00, "2026-12-27", { id: "gas", accountId: "cash" })
    const cards = cardsOn("2026-12-25", {
      ...facts(),
      accounts: [holds(bank, 5_000_00), holds(cash, 0), holds(secondBank, 40_000_00)],
      items: open(rent(9_000_00), second),
    })
    expect(cards.map(({ key }) => key)).toEqual(["short:cash:2026-12-31", "short:bank:2026-12-31"])
  })
})

describe("short of the cushion", () => {
  /** ₹38,400 in the bank. The cushion is ₹10,000. */
  const facts = (amount: number, change: Partial<MoneySnapshot> = {}) => ({
    ...payday,
    items: open(rent(amount)),
    ...change,
  })
  it("says how far, and opens the day", () => {
    expect(cardsOn("2026-12-25", facts(30_400_00))).toEqual([
      {
        key: "cushion:2026-12-31",
        area: "money",
        due: "2026-12-29",
        title: "Short of your cushion on Tuesday",
        text: "What is planned leaves you ₹2,000 below the ₹10,000 that you keep.",
        yes: { label: "See the bills", opens: { sheet: "day", date: "2026-12-29" } },
        no: {
          label: "Got it",
          does: {
            contract: decisionContracts.putOff,
            input: {
              cards: [{ key: "cushion:2026-12-31", until: "2026-12-31", amount: 2_000_00 }],
            },
            said: "Quiet unless it grows",
            quiets: ["cushion:2026-12-31"],
          },
        },
      },
    ])
  })
  it("asks from the first paisa that is missing, which is what safe to spend says", () => {
    expect(cardsOn("2026-12-25", facts(28_400_00))).toEqual([])
    const one = facts(28_400_01)
    expect(quietAfter(cardsOn("2026-12-25", one)[0], "no")).toMatchObject([{ amount: 1 }])
    expect(safeToSpend(snapshot(one)).raw).toBe(-1)
  })
  it("asks only for a day before payday", () => {
    const on = (day: DateKey) =>
      kinds(cardsOn("2026-12-25", { ...payday, items: open(rent(30_400_00, day)) }))
    expect(on("2026-12-30")).toEqual(["cushion"])
    expect(on("2026-12-31")).toEqual([])
    expect(on("2027-01-01")).toEqual([])
  })
  it("asks again once ₹1,000 more is missing with a cushion of ₹10,000, and not before", () => {
    const quiet = quietAfter(cardsOn("2026-12-25", facts(30_400_00))[0], "no")
    const after = (more: number) => kinds(cardsOn("2026-12-25", facts(30_400_00 + more), quiet))
    expect([after(0), after(999_00), after(999_99)]).toEqual([[], [], []])
    expect(after(1_000_00)).toEqual(["cushion"])
  })
  it("asks again after ₹500 where a tenth of the cushion is less", () => {
    const settings = { cushion: 2_000_00, cardsPaidFrom: "now", monthStart: "payday" } as const
    const small = (amount: number) => facts(amount, { settings })
    const quiet = quietAfter(cardsOn("2026-12-25", small(37_000_00))[0], "no")
    expect(kinds(cardsOn("2026-12-25", small(37_499_99), quiet))).toEqual([])
    expect(kinds(cardsOn("2026-12-25", small(37_500_00), quiet))).toEqual(["cushion"])
  })
  it("says so when it is the cards that take it", () => {
    const [found] = cardsOn("2026-12-25", {
      ...payday,
      accounts: [holds(bank, 12_000_00), holds(card, -3_000_00)],
      bills: [bill()],
    })
    expect(found?.title).toBe("Short of your cushion once your card is paid")
  })
  it("stays quiet for thirty days without a payday, and for seven while income is late", () => {
    const of = (mainIncome: MoneySnapshot["mainIncome"]) =>
      quietAfter(cardsOn("2026-12-25", { ...facts(30_400_00), mainIncome })[0], "no")
    expect(of(null)).toEqual([{ key: "cushion:no-payday", until: "2027-01-24", amount: 2_000_00 }])
    expect(of({ payday: null, late: "2026-12-24" })).toEqual([
      { key: "cushion:late-2026-12-24", until: "2027-01-01", amount: 2_000_00 },
    ])
  })
  it("says nothing while no account to spend from is known", () => {
    expect(cardsOn("2026-12-25", { ...payday, accounts: [holds(savings, 9_000_00)] })).toEqual([])
  })
})

describe("the same shortfall, seen by both", () => {
  /** The first account is ₹4,000 short, and all together ₹4,000 below the cushion. */
  const facts = (amount = 9_000_00) => ({
    ...payday,
    accounts: [holds(bank, 5_000_00), holds(secondBank, 10_000_00)],
    items: open(rent(amount)),
  })
  it("is one question, which says both", () => {
    const cards = cardsOn("2026-12-25", facts())
    expect(kinds(cards)).toEqual(["short"])
    expect(cards[0]?.text).toBe(
      "₹4,000 will be missing. You have it in Second bank. All together you are ₹4,000 below the ₹10,000 that you keep.",
    )
  })
  it("is quiet as both after Got it, and each asks by its own rule", () => {
    const quiet = quietAfter(cardsOn("2026-12-25", facts())[0], "no")
    expect(quiet).toEqual([
      { key: "short:bank:2026-12-31", until: "2026-12-31", amount: 4_000_00 },
      { key: "cushion:2026-12-31", until: "2026-12-31", amount: 4_000_00 },
    ])
    expect(cardsOn("2026-12-25", facts(), quiet)).toEqual([])
    expect(kinds(cardsOn("2026-12-25", facts(9_100_00), quiet))).toEqual(["short"])
  })
  it("is asked about the cushion once the money was moved", () => {
    const accounts = [holds(bank, 9_000_00), holds(secondBank, 6_000_00)]
    expect(kinds(cardsOn("2026-12-25", { ...facts(), accounts }))).toEqual(["cushion"])
  })
})

const films = (change: Partial<StoredItem> = {}) =>
  item({
    ...{ id: "films", seriesId: "films", label: "subscription", name: "Films", amount: 499_00 },
    ...{ rule: { repeats: "month", every: 1, day: 29 }, startsOn: "2026-12-29", ...change },
  })
/** The four weeks before the one of Christmas, the last one first. */
const mondays = ["2026-12-14", "2026-12-07", "2026-11-30", "2026-11-23"] as const
const used = (...counts: number[]): ItemDetails["uses"] =>
  counts.map((count, week) => ({ weekOf: mondays[week] ?? "2026-11-23", count, version: 1 }))
const detailsOf = (uses: ItemDetails["uses"], change: object = {}) => ({
  details: { films: { version: 3, tracksUse: true, cancelUrl: null, uses, ...change } },
})

describe("a trial that ends", () => {
  const facts = {
    ...payday,
    items: open(films({ trialEnds: "2026-12-29" })),
    ...detailsOf([], { cancelUrl: "https://films.example/cancel" }),
  }
  it("asks from three days before to the day itself", () => {
    const on = (day: DateKey) => kinds(cardsOn(day, facts))
    expect([on("2026-12-25"), on("2026-12-26")]).toEqual([[], ["trial"]])
    expect([on("2026-12-29"), on("2026-12-30")]).toEqual([["trial"], []])
  })
  it("can be kept or cancelled, and says that the provider has to know", () => {
    const [found] = cardsOn("2026-12-26", facts)
    expect(found).toMatchObject({
      key: "trial:films:2026-12-29",
      due: "2026-12-29",
      title: "The free trial of Films ends on Tuesday",
      text: "Then it takes ₹499 every month. If you cancel it, tell the provider too.",
      yes: { label: "Keep it" },
      no: {
        label: "Cancel it",
        does: {
          contract: timelineContracts.endItem,
          input: { id: "films", version: 3 },
          said: "Films ended here. Cancel it with the provider too",
          link: { label: "Open cancel page", href: "https://films.example/cancel" },
        },
      },
    })
  })
  it("asks nothing more for 90 days once it is kept, also not whether it is used", () => {
    const quiet = quietAfter(cardsOn("2026-12-26", facts)[0], "yes")
    expect(quiet).toEqual([
      { key: "trial:films:2026-12-29", until: "2027-03-26", amount: null },
      { key: "unused:films", until: "2027-03-26", amount: null },
    ])
    const seldom = { ...facts, ...detailsOf(used(0, 0, 0)) }
    expect(cardsOn("2026-12-27", seldom, quiet)).toEqual([])
  })
  it("is the only one that asks when it is little used as well", () => {
    expect(kinds(cardsOn("2026-12-26", { ...facts, ...detailsOf(used(0, 0, 0)) }))).toEqual([
      "trial",
    ])
  })
  it("asks nothing of one that has ended", () => {
    const over = { ...facts, items: open(films({ trialEnds: "2026-12-29", endsOn: "2026-12-28" })) }
    expect(cardsOn("2026-12-26", over)).toEqual([])
  })
})

describe("a subscription that is little used", () => {
  const facts = (uses: ItemDetails["uses"], change: object = {}) => ({
    ...payday,
    items: open(films()),
    ...detailsOf(uses, change),
  })
  it("asks within seven days of its charge, up to the day itself", () => {
    const on = (day: DateKey, startsOn: DateKey) =>
      kinds(
        cardsOn(day, {
          ...facts(used(0, 1, 0)),
          items: open(films({ startsOn, rule: { repeats: "month", every: 1, day: 4 } })),
          ...withPayday(addDays(day, 1)),
        }),
      )
    expect(on("2026-12-25", "2027-01-02")).toEqual([])
    expect(on("2026-12-25", "2027-01-01")).toEqual(["unused"])
    expect(on("2026-12-25", "2026-12-25")).toEqual(["unused"])
  })
  it("says how often it was used, and what that makes of its price", () => {
    const [found] = cardsOn("2026-12-25", facts(used(1, 0, 1, 1)))
    expect(found).toMatchObject({
      key: "unused:films",
      due: "2026-12-29",
      title: "Films takes ₹499 on Tuesday",
      text: "Used 3 times lately, about ₹166 each time. If you cancel it, tell the provider too.",
      yes: { label: "Keep it" },
      no: { label: "Cancel it" },
    })
    expect(cardsOn("2026-12-25", facts(used(0, 0, 0)))[0]?.text).toMatch(/^Not used lately\. /)
  })
  it("asks below four uses, and only when three of the last four weeks are known", () => {
    expect(kinds(cardsOn("2026-12-25", facts(used(1, 1, 1, 1))))).toEqual([])
    expect(kinds(cardsOn("2026-12-25", facts(used(1, 1, 1, 0))))).toEqual(["unused"])
    expect(kinds(cardsOn("2026-12-25", facts(used(0, 0))))).toEqual([])
    expect(kinds(cardsOn("2026-12-25", facts(used(0, 0, 0), { tracksUse: false })))).toEqual([])
  })
  it("asks of one that is paid once a year as well", () => {
    const yearly = open(films({ rule: { repeats: "year", every: 1, day: 29 } }))
    expect(kinds(cardsOn("2026-12-25", { ...facts(used(0, 0, 0)), items: yearly }))).toEqual([
      "unused",
    ])
  })
  it("is quiet for 90 days once it is kept", () => {
    const quiet = quietAfter(cardsOn("2026-12-25", facts(used(0, 0, 0)))[0], "yes")
    expect(quiet).toEqual([{ key: "unused:films", until: "2027-03-25", amount: null }])
    expect(cardsOn("2026-12-25", facts(used(0, 0, 0)), quiet)).toEqual([])
    const later = (day: DateKey) => {
      const [first, second, third] = [-28, -21, -14].map((days) => addDays(day, days))
      const uses = [first, second, third].flatMap((date) =>
        date === undefined ? [] : [{ weekOf: mondayOf(date), count: 0, version: 1 }],
      )
      const next = open(
        films({ startsOn: "2027-03-26", rule: { repeats: "month", every: 1, day: 26 } }),
      )
      return kinds(
        cardsOn(
          day,
          { ...payday, ...withPayday(addDays(day, 1)), items: next, ...detailsOf(uses) },
          quiet,
        ),
      )
    }
    expect(later("2027-03-24")).toEqual([])
    expect(later("2027-03-25")).toEqual(["unused"])
  })
})

describe("a loan that is paid off", () => {
  const pays = (id: string, amount: number, change: Partial<StoredItem> = {}) =>
    item({
      ...{ id: `pays ${id}`, seriesId: id, entryKind: "move", label: "loan", toAccountId: id },
      ...{ name: `Payment of ${id}`, amount, startsOn: "2026-12-05", ...change },
    })
  const since = "2026-12-20"
  const both = open(pays("loan", 4_000_00), pays("second-loan", 3_000_00))
  const settledSince = both.map((one) => ({ ...one, openFrom: "2026-12-25" as const }))
  const facts = (first: number, second: number, items = settledSince) => ({
    ...payday,
    accounts: [holds(bank, 38_400_00), holds(loan, first, since), holds(secondLoan, second, since)],
    items,
  })
  it("asks from the payment on that clears it, and not while a paisa is left", () => {
    expect(kinds(cardsOn("2026-12-25", facts(-90_000_00, -1)))).toEqual([])
    expect(kinds(cardsOn("2026-12-25", facts(-90_000_00, 0)))).toEqual(["cleared"])
    expect(kinds(cardsOn("2026-12-26", facts(-90_000_00, 0)))).toEqual(["cleared"])
  })
  it("offers its payment to the next loan, and says who pays then", () => {
    const [found] = cardsOn("2026-12-25", facts(-90_000_00, 0))
    expect(found).toMatchObject({
      key: "cleared:second-loan",
      due: "2027-01-05",
      title: "Nothing is owed on Old card balance any more",
      text: "Its ₹3,000 a month can go to Personal loan. Main bank then pays ₹7,000 a month for that one, and not ₹4,000.",
      yes: {
        label: "Move the payment",
        does: {
          contract: moneyContracts.endLoanPayment,
          input: {
            ...{ loanId: "second-loan", amount: 3_000_00 },
            to: { loanId: "loan", was: 4_000_00, payerId: "bank" },
          },
          said: "Personal loan gets ₹7,000 a month from its next payment on",
        },
      },
      no: {
        label: "Stop the payment",
        does: { input: { loanId: "second-loan", amount: 3_000_00, to: null } },
      },
    })
  })
  it("can only stop when no other loan is open, and is quiet for 90 days after Got it", () => {
    const cards = cardsOn("2026-12-25", facts(0, 0, settledSince.slice(0, 1)))
    expect(cards).toMatchObject([
      { key: "cleared:loan", yes: { label: "Stop the payment" }, no: { label: "Got it" } },
    ])
    expect(quietAfter(cards[0], "no")).toEqual([
      { key: "cleared:loan", until: "2027-03-25", amount: null },
    ])
  })
  it("asks nothing once its payment has ended", () => {
    const ended = settledSince.map((one) => ({
      ...one,
      item: { ...one.item, endsOn: "2026-12-25" as const },
    }))
    expect(cardsOn("2026-12-25", facts(0, 0, ended))).toEqual([])
  })
})
