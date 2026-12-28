import type { DateKey } from "../../src/shared/date"

/*
 * What people do with a card, one thing after the other, and what has to come out. The table of the
 * rule for card bills, for the plain answer and for the app alike. All amounts are in rupees.
 *
 * The everyday card makes its bill on the 20th, due on the 8th, and the main bank pays it. The bank
 * held 20,000 on 20 December. The card owed nothing on 1 November, and shoes for 3,000 were bought
 * with it on 10 December. So the bill of 20 December is 3,000. Everything happens on 12 January, unless the
 * story says another day.
 */

export type Step =
  | { on: DateKey }
  | { job: true }
  | {
      type: "buy" | "refund" | "pay" | "other"
      name: string
      amount: number
      date: DateKey
      /** A figure that was checked on its day held it already. */
      checked?: { bank?: true; card?: true }
    }
  /** `forBill` is what somebody says of it, now that it is changed. `from` is another bank. */
  | { fix: string; amount?: number; date?: DateKey; forBill?: boolean; from?: "other" }
  | { remove: string }
  /** "It has not gone out yet", of the bill of this day. */
  | { notOut: DateKey }
  /** The real statement, with what it left for the next one. */
  | { statement: DateKey; amount: number; later?: readonly string[] }
  /** The card has other days from now on. */
  | { terms: Terms }
  /** The bank pays the card from now on, or somebody else does. */
  | { payer: boolean }
  /** A look at the card about a day, typed now. */
  | { check: { day: DateKey; amount: number } }
  /** A look at the bank, now. */
  | { bankHolds: number }

interface Terms {
  statementDay: number
  dueDay: number
}

interface Outcome {
  bank: number
  card: number
  /** The assumed payments, the oldest first. */
  assumed: readonly number[]
  left: number
}
export interface Story {
  name: string
  /** Looks at the card in between, typed on that day, before anything on it. */
  checks?: readonly { date: DateKey; owed: number }[]
  /** When the accounts were checked first, what the card owed then, and what of it was on December's bill. */
  start?: { bank?: DateKey; card?: { date: DateKey; owed: number; billed?: number } }
  terms?: Terms
  steps: readonly Step[]
  ends: Outcome
}

const job: Step = { job: true }
const on = (day: DateKey): Step => ({ on: day })
const typed =
  (type: "buy" | "refund" | "pay" | "other") =>
  (amount: number, date: DateKey, name: string = type): Step => ({ type, name, amount, date })
const [buy, refund, pay, other] = [typed("buy"), typed("refund"), typed("pay"), typed("other")]
const fix = (name: string, change: Omit<Extract<Step, { fix: string }>, "fix">): Step => ({
  fix: name,
  ...change,
})
const december: DateKey = "2026-12-20"
const january: DateKey = "2027-01-20"

const statement = (day: DateKey, amount: number, later?: readonly string[]): Step => ({
  ...{ statement: day, amount },
  ...(later && { later }),
})
const notOut = (day: DateKey): Step => ({ notOut: day })

const ends = (bank: number, card: number, assumed: number[], left = 0): Outcome => ({
  ...{ bank, card, assumed, left },
})

export const stories: readonly Story[] = [
  {
    name: "a bill that nobody touches",
    steps: [job],
    ends: ends(17_000, 0, [3_000]),
  },
  {
    name: "A3: the real payment takes the place of the assumed one",
    steps: [job, pay(3_000, "2027-01-12")],
    ends: ends(17_000, 0, []),
  },
  {
    name: "A4, round 1: a refund from before the due day, typed after the job",
    steps: [job, refund(1_000, "2027-01-03")],
    ends: ends(18_000, 0, [2_000]),
  },
  {
    name: "A4, round 2, first: the same beside a payment for something else",
    steps: [job, buy(700, "2027-01-10"), other(700, "2027-01-12"), refund(1_000, "2027-01-03")],
    ends: ends(17_300, 0, [2_000]),
  },
  {
    name: "A4, round 2, second: the same after the next bill was paid",
    steps: [
      ...[job, buy(1_500, "2027-01-10"), on("2027-01-22"), pay(1_500, "2027-01-22")],
      ...[on("2027-01-25"), refund(1_000, "2027-01-03")],
    ],
    ends: ends(16_500, 0, [2_000]),
  },
  {
    name: "A4, round 3: the same after the next statement was confirmed",
    steps: [
      ...[job, buy(1_700, "2027-01-10"), other(1_000, "2027-01-12"), on("2027-01-21")],
      ...[statement(january, 700), refund(1_000, "2027-01-03")],
      ...[on("2027-02-09"), job],
    ],
    ends: ends(16_300, 0, [2_000, 700]),
  },
  {
    name: "A9, round 2: what is bought after the due day is on the next bill",
    steps: [job, refund(1_000, "2027-01-03"), buy(700, "2027-01-10")],
    ends: ends(18_000, -700, [2_000]),
  },
  {
    name: "A9, round 2, the other way round",
    steps: [job, buy(700, "2027-01-10"), refund(1_000, "2027-01-03")],
    ends: ends(18_000, -700, [2_000]),
  },
  {
    name: "A9, round 3: the next statement agrees, and is taken as paid in February",
    steps: [
      ...[job, refund(1_000, "2027-01-03"), buy(700, "2027-01-10"), on("2027-01-21")],
      ...[statement(january, 700), on("2027-02-09"), job],
    ],
    ends: ends(17_300, 0, [2_000, 700]),
  },
  {
    name: "A9, round 3: the same when a person had paid what was left",
    steps: [
      ...[refund(1_000, "2027-01-03"), pay(2_000, "2027-01-05"), buy(700, "2027-01-10")],
      ...[on("2027-01-21"), statement(january, 700), on("2027-02-09"), job],
    ],
    ends: ends(17_300, 0, [700]),
  },
  {
    name: "A11, round 3: a part payment that is corrected",
    steps: [
      ...[pay(1_000, "2027-01-02"), job, buy(700, "2027-01-10"), other(700, "2027-01-10")],
      fix("pay", { amount: 1_500, date: "2027-01-09" }),
    ],
    ends: ends(17_800, -1_500, [], 1_500),
  },
  {
    name: "A11, round 4: two parts that came later than was typed",
    steps: [
      ...[pay(600, "2027-01-02", "first"), pay(400, "2027-01-02", "second"), job],
      ...[buy(700, "2027-01-09"), other(700, "2027-01-10")],
      ...[fix("first", { date: "2027-01-11" }), fix("second", { date: "2027-01-12" })],
      fix("second", { amount: 500 }),
    ],
    ends: ends(18_200, -1_900, [], 1_900),
  },
  {
    name: "A12: a refund from after the due day, typed before the job",
    steps: [
      ...[on("2027-01-09"), refund(500, "2027-01-09"), job, on("2027-01-12")],
      ...[buy(900, "2027-01-10"), other(700, "2027-01-12"), fix("other", { amount: 900 })],
    ],
    ends: ends(16_100, 500, [3_000]),
  },
  {
    name: "N8 a: a check in between, and more paid for something else",
    checks: [{ date: "2027-01-05", owed: 2_000 }],
    steps: [
      ...[refund(1_000, "2027-01-03"), buy(500, "2027-01-06", "early"), job],
      ...[buy(700, "2027-01-10"), other(700, "2027-01-12"), fix("other", { amount: 900 })],
    ],
    ends: ends(17_100, -300, [2_000]),
  },
  {
    name: "N8 b: a check in between, and a refund after it",
    checks: [{ date: "2027-01-05", owed: 2_000 }],
    steps: [
      ...[refund(1_000, "2027-01-03"), buy(500, "2027-01-06", "early"), job],
      ...[buy(700, "2027-01-10"), other(700, "2027-01-12"), refund(400, "2027-01-07", "late")],
    ],
    ends: ends(17_300, -100, [2_000]),
  },
  {
    name: "N9, first: a bill that went up beside a payment for something else",
    steps: [
      ...[job, buy(700, "2027-01-10"), other(700, "2027-01-12")],
      ...[fix("shoes", { amount: 3_200 }), fix("other", { amount: 900 })],
    ],
    ends: ends(15_900, 200, [3_200]),
  },
  {
    name: "N9, second: a part that was lowered beside a payment for something else",
    steps: [
      ...[pay(1_000, "2027-01-02"), job, buy(700, "2027-01-10"), other(700, "2027-01-12")],
      ...[fix("pay", { amount: 800 }), fix("other", { amount: 900 })],
    ],
    ends: ends(18_300, -2_000, [], 2_000),
  },
  {
    name: "Mine: a refund that moves something to the bill after it",
    checks: [{ date: "2026-12-22", owed: 3_000 }],
    steps: [...[buy(1_000, "2026-12-21"), job, on("2027-02-12"), job], refund(1_000, "2026-12-11")],
    ends: ends(17_000, 0, [2_000, 1_000]),
  },
  {
    name: "A13, N11 B: a bill that went up, and less paid for something else",
    steps: [
      ...[job, buy(700, "2027-01-10"), other(900, "2027-01-12")],
      ...[fix("shoes", { amount: 3_200 }), fix("other", { amount: 700 })],
    ],
    ends: ends(16_100, 0, [3_200]),
  },
  {
    name: "N11 A: a transfer from before the statement is deleted",
    start: { bank: "2026-12-01" },
    steps: [pay(500, "2026-12-15"), job, { remove: "pay" }],
    ends: ends(17_000, 0, [3_000]),
  },
  {
    name: "N11 C: a bill that went up before more was paid for something else",
    steps: [
      ...[job, buy(700, "2027-01-10"), fix("shoes", { amount: 3_200 })],
      other(900, "2027-01-12"),
    ],
    ends: ends(15_900, 200, [3_200]),
  },
  {
    name: "A14: a real part payment takes the place of the assumed one",
    steps: [
      ...[on("2027-01-09"), refund(500, "2027-01-09"), job, on("2027-01-12")],
      ...[buy(900, "2027-01-10"), pay(1_000, "2027-01-12")],
    ],
    ends: ends(19_000, -2_400, [], 1_500),
  },
  {
    name: "N10, case 1: bought before the due day and brought back after it",
    steps: [buy(900, "2027-01-04"), refund(900, "2027-01-09"), job],
    ends: ends(17_000, 0, [3_000]),
  },
  {
    name: "N10, case 2: bought and brought back after a check that still owed it",
    checks: [{ date: "2027-01-09", owed: 3_000 }],
    steps: [job, buy(3_000, "2027-01-10"), refund(3_000, "2027-01-12")],
    ends: ends(17_000, -3_000, [3_000]),
  },
  {
    name: "N10, case 2: the same once somebody says that it has not gone out",
    checks: [{ date: "2027-01-09", owed: 3_000 }],
    steps: [job, notOut(december), buy(3_000, "2027-01-10"), refund(3_000, "2027-01-12")],
    ends: ends(20_000, -3_000, [], 3_000),
  },
  {
    // The older bill of 1,000 was not paid, so it is on the one of December as well.
    name: "N10, case 3: the rest of an older bill is on the one after it",
    steps: [
      ...[fix("shoes", { amount: 2_000 }), buy(1_000, "2026-11-10", "old")],
      ...[notOut("2026-11-20"), notOut(december)],
      ...[buy(2_000, "2027-01-10"), refund(2_000, "2027-01-12")],
    ],
    ends: ends(20_000, -3_000, [], 3_000),
  },
  {
    name: "choice 1: a refund from after the due day, typed before the job",
    steps: [on("2027-01-09"), refund(500, "2027-01-09"), job],
    ends: ends(17_000, 500, [3_000]),
  },
  {
    name: "choice 1: the same typed after the job",
    steps: [on("2027-01-09"), job, refund(500, "2027-01-09")],
    ends: ends(17_000, 500, [3_000]),
  },
  {
    name: "choice 2: bought after a refund, all before the due day",
    steps: [refund(1_000, "2027-01-03"), buy(500, "2027-01-06"), job],
    ends: ends(18_000, -500, [2_000]),
  },
  {
    name: "choice 2: the same with a check that agrees",
    checks: [{ date: "2027-01-05", owed: 2_000 }],
    steps: [refund(1_000, "2027-01-03"), buy(500, "2027-01-06"), job],
    ends: ends(18_000, -500, [2_000]),
  },
  {
    name: "choice 2: bought a day after the refund",
    steps: [buy(400, "2027-01-04"), refund(1_000, "2027-01-03"), job],
    ends: ends(18_000, -400, [2_000]),
  },
  {
    name: "choice 4: a part of 600, typed right at once",
    steps: [pay(600, "2027-01-02"), job],
    ends: ends(19_400, -2_400, [], 2_400),
  },
  {
    name: "choice 4: a part of 1,000 that is lowered after the job",
    steps: [pay(1_000, "2027-01-02"), job, fix("pay", { amount: 600 })],
    ends: ends(19_400, -2_400, [], 2_400),
  },
  {
    name: "choice 5: a transfer for the bill, before the job",
    steps: [on("2027-01-09"), buy(700, "2027-01-09"), pay(700, "2027-01-09"), job],
    ends: ends(19_300, -3_000, [], 2_300),
  },
  {
    name: "choice 5: the same after the job",
    steps: [on("2027-01-09"), job, buy(700, "2027-01-09"), pay(700, "2027-01-09")],
    ends: ends(19_300, -3_000, [], 2_300),
  },
  {
    name: "choice 5: a transfer that is not for the bill, before the job",
    steps: [on("2027-01-09"), buy(700, "2027-01-09"), other(700, "2027-01-09"), job],
    ends: ends(16_300, 0, [3_000]),
  },
  {
    name: "choice 5: the same after the job",
    steps: [on("2027-01-09"), job, buy(700, "2027-01-09"), other(700, "2027-01-09")],
    ends: ends(16_300, 0, [3_000]),
  },
  {
    name: "a real payment that is deleted is as if it had never been typed",
    steps: [pay(1_000, "2027-01-05"), job, { remove: "pay" }],
    ends: ends(17_000, 0, [3_000]),
  },
  {
    name: "a transfer that is said to be for the bill only later",
    steps: [...[job, other(3_000, "2027-01-10")], fix("other", { forBill: true })],
    ends: ends(17_000, 0, []),
  },
  {
    name: "a bill that was not out by January, and is on the next one",
    steps: [
      ...[job, buy(700, "2027-01-10"), notOut(december), on("2027-01-21")],
      ...[on("2027-02-09"), job],
    ],
    ends: ends(16_300, 0, [3_700]),
  },
  {
    name: "something typed late for a month that had owed nothing",
    steps: [
      ...[fix("shoes", { date: "2027-01-10" }), job, on("2027-01-25")],
      buy(400, "2026-12-15", "forgotten"),
    ],
    ends: ends(19_600, -3_000, [400], 3_000),
  },
  {
    name: "a part payment, whose rest is on the next bill and taken as paid with that",
    steps: [pay(1_000, "2027-01-02"), job, on("2027-02-09"), job],
    ends: ends(17_000, 0, [2_000]),
  },
  {
    // Said to be the bill of December, which had not gone out by then.
    name: "the real payment after the next statement day",
    steps: [job, on("2027-01-22"), notOut(december), pay(3_000, "2027-01-22")],
    ends: ends(17_000, 0, []),
  },
  {
    name: "a due day that is the statement day",
    terms: { statementDay: 20, dueDay: 20 },
    steps: [on("2027-01-21"), buy(700, "2027-01-20"), job],
    ends: ends(17_000, -700, [3_000], 700),
  },
  {
    name: "everything on the statement day",
    steps: [...[buy(100, "2026-12-20"), refund(50, "2026-12-20"), pay(200, "2026-12-20")], job],
    ends: ends(16_950, 0, [2_850]),
  },
  {
    name: "a purchase and a refund on the due day",
    steps: [buy(300, "2027-01-08"), refund(1_000, "2027-01-08"), job],
    ends: ends(17_700, 0, [2_300]),
  },
  {
    name: "a payment on the due day",
    steps: [pay(500, "2027-01-08"), job],
    ends: ends(19_500, -2_500, [], 2_500),
  },
  {
    name: "a payment on the next statement day",
    steps: [job, on("2027-01-21"), pay(500, "2027-01-20")],
    ends: ends(19_500, -2_500, [], 2_500),
  },
  {
    name: "two purchases and a refund on one day",
    steps: [
      ...[buy(500, "2027-01-03", "bread"), buy(400, "2027-01-03", "tea")],
      ...[refund(1_200, "2027-01-03"), job],
    ],
    ends: ends(17_300, 0, [2_700]),
  },
  {
    name: "a card that was looked at only after the statement day",
    start: { card: { date: "2026-12-22", owed: 3_000 } },
    steps: [job],
    ends: ends(20_000, -3_000, []),
  },
  {
    name: "a charge that the statement left for the next one",
    steps: [
      ...[buy(300, "2026-12-19", "dinner"), on("2026-12-22")],
      statement(december, 3_000, ["dinner"]),
      ...[on("2027-01-12"), job, on("2027-01-21")],
    ],
    ends: ends(17_000, -300, [3_000], 300),
  },
  {
    name: "a purchase of the statement day that the statement did not know",
    steps: [
      ...[on("2026-12-22"), statement(december, 3_000)],
      ...[buy(250, "2026-12-20"), on("2027-01-12"), job],
    ],
    ends: ends(17_000, -250, [3_000]),
  },
  {
    name: "a statement day that comes before the due day of the last bill",
    steps: [...[job, on("2027-01-15")], { terms: { statementDay: 5, dueDay: 8 } }],
    ends: ends(17_000, 0, [3_000]),
  },
  {
    name: "a statement day that comes after the due day of the last bill",
    steps: [
      ...[job, buy(700, "2027-01-09"), on("2027-01-15")],
      { terms: { statementDay: 10, dueDay: 8 } },
    ],
    ends: ends(17_000, -700, [3_000]),
  },
  {
    name: "a due day that is changed once the bill was taken as paid",
    steps: [...[job, on("2027-01-15")], { terms: { statementDay: 20, dueDay: 25 } }],
    ends: ends(17_000, 0, [3_000]),
  },
  {
    name: "a statement of the due day that says what the books say",
    terms: { statementDay: 20, dueDay: 20 },
    steps: [buy(700, "2027-01-10"), on("2027-01-21"), job, statement(january, 700)],
    ends: ends(17_000, -700, [3_000], 700),
  },
  {
    name: "a look at the card about the due day, a day later",
    steps: [on("2027-01-09"), job, { check: { day: "2027-01-08", amount: 0 } }],
    ends: ends(17_000, 0, [3_000]),
  },
  {
    name: "a payment of the last day of a bill, typed after the statement of that day",
    steps: [
      ...[job, buy(700, "2027-01-10"), on("2027-01-21"), statement(january, 700)],
      pay(700, "2027-01-20"),
    ],
    ends: ends(16_300, 0, [3_000]),
  },
  {
    name: "a part payment of that day",
    steps: [
      ...[job, buy(700, "2027-01-10"), on("2027-01-21"), statement(january, 700)],
      ...[pay(500, "2027-01-20"), on("2027-02-09"), job],
    ],
    ends: ends(16_500, -200, [3_000], 200),
  },
  {
    name: "a part payment of the statement day itself, typed after the statement",
    steps: [
      ...[on("2026-12-22"), statement(december, 3_000), pay(1_000, "2026-12-20")],
      ...[on("2027-01-12"), job],
    ],
    ends: ends(19_000, -2_000, [], 2_000),
  },
  {
    name: "the same for something else",
    steps: [
      ...[on("2026-12-22"), statement(december, 3_000), other(1_000, "2026-12-20")],
      ...[on("2027-01-12"), job],
    ],
    ends: ends(16_000, 1_000, [3_000]),
  },
  {
    name: "a statement day that is changed after the payment",
    steps: [
      ...[on("2027-01-11"), pay(3_000, "2027-01-11"), on("2027-01-12")],
      { terms: { statementDay: 10, dueDay: 8 } },
    ],
    ends: ends(17_000, 0, []),
  },
  {
    name: "a statement day that is changed while the last bill is open",
    start: { bank: "2026-11-01" },
    terms: { statementDay: 20, dueDay: 15 },
    steps: [
      ...[{ remove: "shoes" }, buy(3_000, "2026-11-10", "bag"), buy(700, "2026-12-10")],
      ...[on("2026-12-22"), job, pay(700, "2026-12-22"), on("2026-12-23")],
      { terms: { statementDay: 10, dueDay: 15 } },
    ],
    ends: ends(16_300, 0, [3_000]),
  },
  {
    name: "a statement day that is changed once both bills are over",
    start: { bank: "2026-11-01" },
    terms: { statementDay: 10, dueDay: 15 },
    steps: [
      ...[{ remove: "shoes" }, buy(3_000, "2026-11-05", "bag"), buy(700, "2026-11-18")],
      ...[on("2026-12-25"), { terms: { statementDay: 20, dueDay: 15 } }],
    ],
    ends: ends(16_300, 0, [3_000, 700]),
  },
  {
    name: "a statement day that is changed before the job",
    steps: [
      ...[refund(1_000, "2027-01-03"), buy(500, "2027-01-04"), on("2027-01-15")],
      ...[{ terms: { statementDay: 5, dueDay: 8 } }, job],
    ],
    ends: ends(18_000, -500, [2_000]),
  },
  {
    name: "a charge that was left for the next bill, whose day was changed",
    steps: [
      ...[buy(300, "2026-12-19", "dinner"), on("2026-12-22")],
      ...[statement(december, 3_000, ["dinner"]), on("2027-01-12"), job, on("2027-01-15")],
      ...[{ terms: { statementDay: 10, dueDay: 8 } }, on("2027-02-11")],
    ],
    ends: ends(17_000, -300, [3_000], 300),
  },
  {
    name: "a statement day that is changed before the card had a bill",
    start: { bank: "2026-12-01", card: { date: "2026-12-01", owed: 0 } },
    terms: { statementDay: 25, dueDay: 28 },
    steps: [on("2026-12-19"), { terms: { statementDay: 12, dueDay: 16 } }, job],
    ends: ends(20_000, -3_000, []),
  },
  {
    name: "the same, a month later",
    start: { bank: "2026-12-01", card: { date: "2026-12-01", owed: 0 } },
    terms: { statementDay: 25, dueDay: 28 },
    steps: [
      ...[on("2026-12-19"), { terms: { statementDay: 12, dueDay: 16 } }],
      ...[on("2027-01-13"), job],
    ],
    ends: ends(20_000, -3_000, [], 3_000),
  },
  {
    name: "a payment of an old statement day that came from another bank, seen a month later",
    terms: { statementDay: 20, dueDay: 10 },
    steps: [
      ...[on("2026-12-19"), { remove: "shoes" }, buy(3_000, "2026-11-10", "bag")],
      ...[buy(1_500, "2026-12-10"), on("2026-12-20"), pay(3_000, "2026-12-20")],
      ...[on("2026-12-21"), statement(december, 1_500), on("2027-01-12"), job],
      ...[on("2027-01-21"), statement(january, 0), on("2027-01-22"), fix("pay", { from: "other" })],
    ],
    ends: ends(18_500, 0, [1_500]),
  },
  {
    name: "a payment that only the figure of the card held",
    start: { bank: "2027-01-08" },
    checks: [{ date: "2027-01-08", owed: 2_000 }],
    steps: [
      {
        ...{ type: "pay", name: "pay", amount: 1_000, date: "2027-01-08" },
        checked: { card: true },
      },
      job,
    ],
    ends: ends(19_000, -2_000, [], 2_000),
  },
  {
    name: "a payment for something else that moves to the next bill",
    steps: [
      ...[job, buy(700, "2027-01-10"), other(500, "2027-01-12"), on("2027-01-22")],
      ...[fix("other", { date: "2027-01-22" }), on("2027-02-09"), job],
    ],
    ends: ends(16_500, -200, [3_000], 200),
  },
  {
    name: "another account that pays the card, after the due day",
    steps: [
      ...[on("2027-01-10"), job, { payer: false }, on("2027-01-12")],
      ...[pay(500, "2027-01-12"), { remove: "pay" }],
    ],
    ends: ends(17_000, 0, [3_000]),
  },
  {
    name: "another account that pays the card, before the due day",
    steps: [on("2027-01-05"), { payer: false }, on("2027-01-12"), job],
    ends: ends(20_000, 0, [3_000]),
  },
  {
    name: "a bill that had not gone out, on the day after the next one was due",
    steps: [job, notOut(december), on("2027-02-09"), job],
    ends: ends(17_000, 0, [3_000]),
  },
]
