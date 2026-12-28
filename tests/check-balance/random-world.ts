import * as fc from "fast-check"
import { addDays, type DateKey, startOf } from "../../src/shared/date"
import {
  accountRow,
  billRow,
  cardRow,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  personRow,
  settlementRow,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { timeZone } from "../helpers/clock"
import type { Start } from "../memory/world"
import { billsOut, type PlainWorld } from "./plain-check"

/* Households drawn at random, as the plain version has them and as the database would. */

export const today: DateKey = "2026-12-25"
export const names = {
  bank: "Main bank",
  card: "Everyday card",
  cash: "Cash",
  savings: "Savings",
  loan: "Bike loan",
  person: "Ravi",
} as const
export type Holder = keyof typeof names
const holders = Object.keys(names) as Holder[]

const ago = (days: number) => addDays(today, -days)
const rupees = fc.oneof(
  { weight: 3, arbitrary: fc.integer({ min: 1, max: 60 }).map((some) => some * 100) },
  fc.integer({ min: 1, max: 9_000 }),
)
/** Where money goes. Null is the world outside. */
const ways = fc.constantFrom<readonly [Holder | null, Holder | null]>(
  ["bank", null],
  ["bank", null],
  [null, "bank"],
  ["card", null],
  ["cash", null],
  ["bank", "card"],
  ["bank", "card"],
  ["savings", "card"],
  ["card", null],
  ["bank", "savings"],
  ["savings", "bank"],
  ["bank", "loan"],
  ["bank", "loan"],
  ["bank", "cash"],
  ["cash", "bank"],
  ["bank", "person"],
  ["person", "bank"],
)
const minute = fc.integer({ min: 0, max: 40 })
const days = (max: number) => fc.oneof(fc.nat(Math.min(6, max)), fc.nat(max))
/** In days from today, and mostly where a check asks about it. Some are of the bill before. */
const due = fc.oneof(
  { weight: 3, arbitrary: fc.integer({ min: -5, max: 0 }) },
  fc.integer({ min: -9, max: 8 }),
  fc.integer({ min: -50, max: 8 }),
)
const aRead = (from: number, to: number, max: number) =>
  fc.record({ amount: fc.integer({ min: from, max: to }), back: days(max), minute })

const drawn = fc.record({
  reads: fc.record({
    bank: aRead(-2_000, 60_000, 9),
    // Mostly before its last two statements, so that they say something.
    card: fc.oneof(
      aRead(-20_000, 1_000, 60),
      aRead(-20_000, 0, 20).map((read) => ({ ...read, back: read.back + 40 })),
    ),
    cash: aRead(-1_500, 3_000, 9),
    savings: aRead(0, 90_000, 9),
    loan: aRead(-9_000, -100, 9),
    person: aRead(-4_000, 4_000, 9),
  }),
  statementDay: fc.integer({ min: 1, max: 28 }),
  // Often a few days ago, as time has then just settled the bill.
  dueDay: fc.oneof(fc.integer({ min: 18, max: 25 }), fc.integer({ min: 1, max: 28 })),
  notOut: fc.constantFrom<readonly number[]>([], [], [0], [1], [0, 1]),
  moves: fc.array(
    fc.record({ way: ways, amount: rupees, back: days(50), minute, isHeld: fc.nat(5) }),
    { maxLength: 8 },
  ),
  plans: fc.array(
    fc.record({
      ...{ way: ways, amount: rupees, due },
      is: fc.constantFrom("open", "open", "open", "waits"),
    }),
    { minLength: 1, maxLength: 6, size: "max" },
  ),
})
type Drawn = typeof drawn extends fc.Arbitrary<infer T> ? T : never

const nameOf = (holder: Holder | null) => (holder === null ? null : names[holder])

/**
 * One payment to a loan at most, as how several share what is left of it is no matter of a check.
 */
const isAlone = ({ way }: Drawn["plans"][number], index: number, all: Drawn["plans"]) =>
  way[1] !== "loan" || all.findIndex((one) => one.way[1] === "loan") === index

function worldOf({ reads, moves, plans, statementDay, dueDay, notOut }: Drawn): PlainWorld {
  // Nothing happens twice in the same minute.
  const readOf = (holder: Holder) => {
    const { amount, back, minute } = reads[holder]
    return { day: ago(back), amount, typed: minute * 20 + holders.indexOf(holder) }
  }
  const { day, amount, typed } = readOf("card")
  const world: PlainWorld = {
    ...{ today, typed: 1_300, paid: {} },
    accounts: Object.fromEntries(
      holders.map((holder) => [names[holder], { kind: holder, read: readOf(holder) }]),
    ),
    moves: moves.map(({ way: [from, to], amount, back, minute, isHeld }, index) => ({
      ...{ from: nameOf(from), to: nameOf(to), amount, day: ago(back) },
      ...{ typed: minute * 20 + 6 + index },
      heldBy: isHeld === 0 ? [from, to].flatMap((one) => nameOf(one) ?? []) : [],
    })),
    plans: plans.filter(isAlone).map(({ way: [from, to], amount, due, is }, index) => ({
      ...{ name: `Plan ${String(index)}`, from: nameOf(from), to: nameOf(to), amount },
      ...{ due: addDays(today, due), is },
    })),
    card: {
      ...{ name: names.card, payer: names.bank, statementDay, dueDay, notOut: [] },
      reads: [{ day, amount: 0 - amount, typed, typedOn: day }],
    },
  }
  const known = billsOut(world)
  const waiting = notOut.flatMap((index) => known[index]?.day ?? [])
  return { ...world, card: { ...world.card, notOut: waiting } }
}

/**
 * A bill that came and was paid within days, with something on it that is still asked about. When
 * that was not bought after all, the bill shrinks or goes, and its payment has to stay.
 */
const quickBill = fc
  .record({ rest: drawn, amount: rupees, due: fc.integer({ min: -5, max: -4 }), paid: fc.nat(2) })
  .map(({ rest, amount, due, paid }): Drawn => {
    const card = { ...rest.reads.card, back: rest.reads.card.back + 10 }
    return {
      ...{ ...rest, reads: { ...rest.reads, card }, statementDay: 21, dueDay: 22 + paid },
      plans: [{ way: ["card", null], amount, due, is: "open" }, ...rest.plans.slice(0, 4)],
      notOut: [],
    }
  })
/**
 * A payment of the bill before the last one that nobody has confirmed, on a card that was not looked
 * at since. It is seldom what the app took as paid, and what is missing is then on the last bill.
 */
const oldPayment = fc
  .record({ rest: drawn, owed: rupees, amount: rupees, due: fc.integer({ min: -44, max: -38 }) })
  .map(({ rest, owed, amount, due }): Drawn => {
    const { bank, card } = rest.reads
    const reads = {
      ...rest.reads,
      ...{ bank: { ...bank, back: 50 }, card: { ...card, back: 50, amount: -owed } },
    }
    const plan = { way: ["bank", "card"], amount, due, is: "waits" } as const
    const moves = rest.moves.filter(({ way }) => way[1] !== "card")
    return {
      ...{ ...rest, reads, moves, statementDay: 10, dueDay: 17, notOut: [] },
      plans: [plan, ...rest.plans.slice(0, 2)],
    }
  })
export const anyWorld: fc.Arbitrary<PlainWorld> = fc
  .oneof({ weight: 7, arbitrary: drawn }, quickBill, oldPayment)
  .map(worldOf)

const minutesOn = (day: DateKey, minute: number) => startOf(day, timeZone) + minute * 60_000
/** The moment of a world, as the server has it. */
export const momentOf = ({ typed }: PlainWorld) => minutesOn(today, typed)

/** The rows of the database for a household in which nothing was settled yet. */
export function startOfWorld(world: PlainWorld): Start {
  const { accounts, moves, plans, card } = world
  return {
    accountTypes: startTypes,
    accounts: [
      accountRow(names.bank),
      cardRow(names.card, {
        ...{ position: 1, statementDay: card.statementDay, dueDay: card.dueDay },
      }),
      accountRow(names.cash, { position: 2, typeId: typeOf("Cash").id }),
      accountRow(names.savings, { position: 3, typeId: typeOf("Savings").id }),
      accountRow(names.loan, { position: 4, typeId: typeOf("Loan").id }),
      personRow(names.person),
    ],
    balanceChecks: Object.entries(accounts).map(([name, { read }]) =>
      checkRow(name, read.amount * 100, {
        ...{ date: read.day, checkedAt: minutesOn(read.day, read.typed) },
      }),
    ),
    cardStatements: billsOut(world)
      .filter(({ day }) => card.notOut.includes(day))
      .map(({ day: statementDate, due: dueDate, end: endsOn }) =>
        billRow(names.card, {
          ...{ statementDate, dueDate, endsOn, paidFromId: idOf(names.bank) },
          ...{ amount: 0, confirmed: false, reopened: true },
        }),
      ),
    items: [
      // What makes it a loan that is paid back. It costs nothing, and is paid from next year on.
      itemRow("Loan payment", {
        ...{ entryKind: "move", label: "loan", toAccountId: idOf(names.loan), rateBps: 0 },
        startsOn: "2027-06-05",
      }),
      ...plans.map(({ name, from, to, amount, due }) =>
        itemRow(name, {
          ...{ rule: { repeats: "once" }, startsOn: due, amount: amount * 100 },
          ...(from === null
            ? { entryKind: "in", label: "income", accountId: idOf(to ?? "") }
            : to === null
              ? { accountId: idOf(from) }
              : {
                  ...{ entryKind: "move", label: "move" },
                  ...{ accountId: idOf(from), toAccountId: idOf(to) },
                }),
        }),
      ),
    ],
    settlements: plans
      .filter(({ is }) => is === "waits")
      .map(({ name, due }) => settlementRow(name, due, { result: "reopened" })),
    transactions: moves.map(({ from, to, amount, day, typed, heldBy }, index) => {
      const account = from ?? to ?? ""
      return entryRow(`Move ${String(index)}`, {
        kind: from === null ? "in" : to === null ? "out" : "move",
        accountId: idOf(account),
        toAccountId: from === null || to === null ? null : idOf(to),
        ...{ amount: amount * 100, date: day, enteredAt: minutesOn(day, typed) },
        beforeCheck: heldBy.includes(account),
        toBeforeCheck: from !== null && to !== null && heldBy.includes(to),
      })
    }),
  }
}
