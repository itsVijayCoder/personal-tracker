import * as fc from "fast-check"
import {
  type CardAccount,
  cardBills,
  type CardFacts,
  type OwnAccount,
} from "@/modules/money/domain"
import {
  type Item,
  mainIncomeOf,
  type MoneySettings,
  type MoneySnapshot,
  type SafeToSpend,
  safeToSpend,
} from "@/modules/timeline/domain"
import { addDays, addMonths, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import { bank, card, cash, loan, ravi, savings, secondBank, secondCard } from "../fixtures/money"
import { bill, holds, item, open, salary, snapshot, today } from "../fixtures/timeline"

export type Mode = MoneySettings["cardsPaidFrom"]

/** Whoever can pay for something. The first two count for safe to spend, the others do not. */
export const counted = [bank.id, secondBank.id] as const
const others = ["off", savings.id] as const
const anybody = [...counted, ...others]

/** How much is planned to be paid to the card, next to what it needs. */
const levels = ["none", "below", "equal", "above"] as const
export interface World {
  snapshot: MoneySnapshot
  /** The card that the table talks about. Another one is there as well. */
  subject: CardAccount
  owed: Paise
  /** What is set aside for the card before planned payments are looked at. */
  need: Paise
  /** What accounts that count are planned to pay it in the window. */
  planned: Paise
  /** Everything that is planned pays something that is owed on its day, as far as there is a need. */
  isInTime: boolean
  /** The last day on which a payment finds the first bill open. */
  openUntil: DateKey
}

/** Random numbers that a row makes its change with. */
export interface Draw {
  size: "least" | "part" | "most"
  part: number
  amount: Paise
  payer: (typeof counted)[number]
  other: (typeof others)[number]
  day: number
  bits: number
}

const amount = fc.oneof(
  fc.integer({ min: 1, max: 80 }).map((hundreds) => hundreds * 100_00),
  fc.integer({ min: 1, max: 8_000_00 }),
)
const day = fc.oneof({ weight: 3, arbitrary: fc.nat(9) }, fc.integer({ min: -3, max: 40 }))
const cardDay = fc.integer({ min: 1, max: 28 })

const aCard = fc.record({
  // One in six has something in credit, or nothing owed.
  balance: fc.oneof(
    { weight: 5, arbitrary: amount.map((owed) => -owed) },
    fc.constantFrom(0, 1, 300_00, 2_000_00),
  ),
  statementDay: cardDay,
  dueDay: cardDay,
  payer: fc.constantFrom(...counted, ...counted, ...others),
  /** The open bill in hundredths of what is owed, more after a refund, and what was paid of it. */
  billed: fc.constantFrom(null, 100, 60, 25, 140),
  paid: fc.constantFrom(0, 0, 500_00),
  charges: fc.array(fc.record({ day, amount }), { maxLength: 2 }),
})
type CardDraw = typeof aCard extends fc.Arbitrary<infer T> ? T : never

const facts = fc.record({
  balances: fc.record({
    bank: fc.integer({ min: -3_000_00, max: 60_000_00 }),
    second: fc.integer({ min: -3_000_00, max: 30_000_00 }),
  }),
  cushion: fc.oneof(amount, fc.constant(0)),
  /** Days to payday, a salary that is late, or none. */
  payday: fc.oneof(
    { weight: 6, arbitrary: fc.integer({ min: 1, max: 35 }) },
    fc.constantFrom("late", "none"),
  ),
  subject: aCard,
  second: aCard,
  moves: fc.array(
    fc.record({
      kind: fc.constantFrom(
        "bill",
        "income",
        "friend",
        "from savings",
        "to savings",
        "between",
        "loan",
      ),
      from: fc.constantFrom(...anybody),
      day,
      amount,
      monthly: fc.boolean(),
    }),
    { maxLength: 6 },
  ),
  level: fc.constantFrom(...levels),
  plan: fc.record({
    part: fc.integer({ min: 1, max: 99 }),
    split: fc.integer({ min: 0, max: 100 }),
    days: fc.tuple(fc.nat(60), fc.nat(60)),
    payers: fc.tuple(fc.constantFrom(...counted), fc.constantFrom(...counted)),
    /** Payments that must not matter: from elsewhere, or after the window. */
    noise: fc.array(fc.record({ day: fc.nat(40), from: fc.constantFrom(...anybody), amount }), {
      maxLength: 2,
    }),
  }),
})

const draw: fc.Arbitrary<Draw> = fc.record({
  size: fc.constantFrom("least", "part", "part", "most"),
  part: fc.integer({ min: 1, max: 99 }),
  amount,
  payer: fc.constantFrom(...counted),
  other: fc.constantFrom(...others),
  day: fc.nat(60),
  bits: fc.nat(255),
})

/** The first time a day of the month comes round after a date. */
export function nextOn(day: number, after: DateKey): DateKey {
  const same = addMonths(after, 0, day)
  return same > after ? same : addMonths(after, 1, day)
}

/**
 * The cards were looked at the evening before. On the day itself, what is bought would count with
 * what a look says of that day.
 */
const yesterday = addDays(today, -1)

function cardOf(like: CardAccount, drawn: CardDraw): { account: CardAccount; bills: CardFacts[] } {
  const { statementDay, dueDay, payer, balance, billed, paid } = drawn
  const account = { ...like, card: { statementDay, dueDay, paidFromId: payer } }
  if (billed === null) return { account, bills: [] }
  const statementDate = addMonths(nextOn(statementDay, addDays(today, -1)), -1)
  const amount = Math.floor((Math.max(0, -balance) * billed) / 100)
  const dueDate = nextOn(dueDay, statementDate)
  // One that is past its day is open only because somebody said that it has not gone out yet.
  const reopened = dueDate < today
  const drawnBill = { accountId: like.id, statementDate, dueDate, amount, reopened }
  return { account, bills: [bill({ ...drawnBill, paid, paidOn: yesterday })] }
}

const charge = (accountId: string, { day, amount }: { day: number; amount: Paise }, id: string) =>
  item({ id, accountId, amount, rule: { repeats: "once" }, startsOn: addDays(today, day) })

export const plannedTo = (
  cardId: string,
  from: string,
  amount: Paise,
  date: DateKey,
  id: string,
): Item =>
  item({
    id,
    entryKind: "move",
    label: "move",
    accountId: from,
    toAccountId: cardId,
    amount,
    rule: { repeats: "once" },
    startsOn: date,
  })

const sides = {
  bill: { entryKind: "out" },
  income: { entryKind: "in" },
  friend: { entryKind: "move", accountId: ravi.id, toAccountId: bank.id },
  "from savings": { entryKind: "move", accountId: savings.id, toAccountId: secondBank.id },
  "to savings": { entryKind: "move", accountId: bank.id, toAccountId: savings.id },
  between: { entryKind: "move", accountId: bank.id, toAccountId: secondBank.id },
  loan: { entryKind: "move", accountId: bank.id, toAccountId: loan.id, label: "loan" },
} as const

export const withItems = (snapshot: MoneySnapshot, ...items: Item[]): MoneySnapshot => ({
  ...snapshot,
  items: [...snapshot.items, ...open(...items)],
})

/** A bill is over once its due day is. One that waits for a person is on the next one, and over with that. */
export function openUntilOf(
  { cards }: Pick<MoneySnapshot, "cards">,
  { id, card }: CardAccount,
): DateKey {
  const facts = cards.find(({ accountId }) => accountId === id)
  const out = facts && cardBills(facts, today).at(-1)
  if (out === undefined || out.statementDate !== facts?.bills.at(-1)?.statementDate) {
    return nextOn(card.dueDay, nextOn(card.statementDay, yesterday))
  }
  return out.reopened || out.paid > 0 ? nextOn(card.dueDay, out.endsOn) : out.dueDate
}

/** A household with two banks, an account that is switched off, savings, two cards and a loan. */
function build(mode: Mode, drawn: typeof facts extends fc.Arbitrary<infer T> ? T : never): World {
  const { balances, cushion, payday, level, plan, moves } = drawn
  const subject = cardOf(card, drawn.subject)
  const second = cardOf(secondCard, drawn.second)
  const off: OwnAccount = { ...cash, id: "off", counts: false }
  const incomes =
    payday === "none" ? [] : [salary({ startsOn: addDays(today, payday === "late" ? -1 : payday) })]
  const dated = moves.map(({ kind, from, day, amount, monthly }, index) => {
    const startsOn = addDays(today, day)
    const rule = monthly
      ? ({ repeats: "month", every: 1, day: Number(startsOn.slice(8)) } as const)
      : ({ repeats: "once" } as const)
    return item({ id: `move ${index}`, accountId: from, amount, rule, startsOn, ...sides[kind] })
  })
  const items = open(
    ...incomes,
    ...dated,
    ...drawn.subject.charges.map((one, index) => charge(card.id, one, `charge ${index}`)),
    ...drawn.second.charges.map((one, index) => charge(secondCard.id, one, `second ${index}`)),
  )
  const bare = snapshot({
    items,
    accounts: [
      holds(bank, balances.bank),
      holds(secondBank, balances.second),
      holds(off, 2_000_00),
      holds(savings, 60_000_00),
      holds(ravi, 800_00),
      // Large enough that no payment here is ever its last.
      holds(loan, -9_00_000_00),
      holds(subject.account, drawn.subject.balance, yesterday),
      holds(second.account, drawn.second.balance, yesterday),
    ],
    bills: [...subject.bills, ...second.bills],
    settings: { cushion, cardsPaidFrom: mode, monthStart: "payday" },
    mainIncome: mainIncomeOf(items, today),
  })
  const asideIn = ({ setAside }: SafeToSpend) =>
    setAside.find(({ cardId }) => cardId === card.id)?.amount ?? 0
  const without = safeToSpend(bare)
  const { window } = without
  const need = asideIn(without)
  const planned = {
    none: 0,
    below: Math.floor((need * plan.part) / 100),
    equal: need,
    above: need + plan.part * 10_00,
  }[level]
  const first = Math.floor((planned * plan.split) / 100)
  const inWindow = (day: number) => addDays(today, day % window.days)
  const noise = plan.noise.filter(
    ({ day, from }) => day >= window.days || others.some((id) => id === from),
  )
  const plans = [
    { amount: first, date: inWindow(plan.days[0]), from: plan.payers[0] },
    { amount: planned - first, date: inWindow(plan.days[1]), from: plan.payers[1] },
    ...noise.map(({ amount, day, from }) => ({ amount, date: addDays(today, day), from })),
  ]
  const whole = withItems(
    bare,
    ...plans
      .filter(({ amount }) => amount > 0)
      .map(({ from, amount, date }, index) =>
        plannedTo(card.id, from, amount, date, `plan ${index}`),
      ),
  )
  const owed = Math.max(0, -drawn.subject.balance)
  return {
    ...{ snapshot: whole, subject: subject.account, owed, need, planned },
    // Only some rows ask, and each answer costs as much as the figure itself.
    get isInTime() {
      return asideIn(safeToSpend(whole)) === Math.max(need, planned)
    },
    get openUntil() {
      return openUntilOf(whole, subject.account)
    },
  }
}

export const aWorld = (mode: Mode): fc.Arbitrary<{ world: World; draw: Draw }> =>
  fc.record({ world: facts.map((drawn) => build(mode, drawn)), draw })
