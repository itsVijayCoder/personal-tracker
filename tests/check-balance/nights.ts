import * as fc from "fast-check"
import { cardBills, type CardFacts } from "../../src/modules/money/domain"
import { type AccountShort, type MoneySnapshot, project } from "../../src/modules/timeline/domain"
import { addDays, addMonths, type DateKey, daysBetween } from "../../src/shared/date"
import { runJob } from "../card-bills/play"
import { billRow, cardRow, checkRow, idOf, itemRow } from "../fixtures/lists"
import { type MoneyApp, openMoney } from "../memory/money-app"
import type { Start } from "../memory/world"
import { billsOut, type PlainWorld, timePassed } from "./plain-check"
import { anyWorld, momentOf, names, startOfWorld, today } from "./random-world"

/* Households that nobody touches for ten weeks, and what the app itself makes of them each night. */

type PlainPlan = PlainWorld["plans"][number]

const other = "Travel card"
export const [bank, cash, savings] = [idOf(names.bank), idOf(names.cash), idOf(names.savings)]
export const cards = [idOf(names.card), idOf(other)] as const
export const counts = (id: string | null) => id === bank || id === cash

/** By then everything that was planned has happened, and every bill of it is over. */
const nights = 100
const lastPlan = 60

/** A day of the next weeks: any, or one on which a statement is made or a bill is due. */
type Day = { ahead: number } | { on: "statement" | "due"; month: number }
const aDay: fc.Arbitrary<Day> = fc.oneof(
  fc.record({ ahead: fc.integer({ min: 1, max: lastPlan }) }),
  fc.record({ on: fc.constantFrom("statement", "due"), month: fc.nat(2) }),
)
const some = fc.integer({ min: 1, max: 30 }).map((hundreds) => hundreds * 100)
const payer = fc.constantFrom(names.bank, names.bank, names.savings, names.cash)
/** What nobody has confirmed only a person can settle. It is let in, but not everywhere. */
const isOpen = fc.constantFrom<PlainPlan["is"]>("open", "open", "open", "open", "waits")

const drawn = fc.record({
  world: anyWorld,
  /** Who the last bill was made for, and who pays the card since. */
  payers: fc.oneof(
    payer.map((one) => [one, one] as const),
    fc.tuple(payer, payer),
  ),
  /** How far apart the plans of the world are, so that some are on both sides of a due day. */
  step: fc.integer({ min: 1, max: 5 }),
  mayWait: fc.boolean(),
  payments: fc.array(
    fc.record({
      from: payer,
      // Some are more than all that is owed.
      amount: fc.oneof({ weight: 5, arbitrary: some }, fc.constant(25_000)),
      ...{ day: aDay, to: fc.nat(3), is: isOpen },
    }),
    { maxLength: 3 },
  ),
  charges: fc.array(fc.record({ amount: some, day: aDay, to: fc.nat(3) }), { maxLength: 3 }),
  standing: fc.option(
    fc.record({
      ...{ from: payer, amount: some, startsOn: fc.integer({ min: 1, max: 25 }) },
      weeks: fc.option(fc.integer({ min: 1, max: 3 })),
    }),
  ),
  second: fc.record({
    ...{ owes: fc.integer({ min: -5, max: 60 }), payer },
    ...{ statementDay: fc.integer({ min: 1, max: 28 }), dueDay: fc.integer({ min: 1, max: 28 }) },
  }),
  /** Somebody looked at the card just before the first night. */
  isJustChecked: fc.boolean(),
  /** Little in the bank, so that one account does not cover its bills and the other may. */
  held: fc.option(fc.record({ bank: some, cash: some.map((one) => one * 4) })),
})
type Drawn = typeof drawn extends fc.Arbitrary<infer T> ? T : never

export interface Household {
  world: PlainWorld
  start: Start
  payers: readonly [string, string]
  /** What is planned to be paid to each card, as far as the nights go. */
  payments: readonly { cardId: string; from: string; on: DateKey; amount: number }[]
  /** What somebody said has not happened yet, and that has nothing to do with a card. */
  waiting: readonly { from: string; to: string | null; on: DateKey; amount: number }[]
  /** The mornings after each day on which something can have changed. */
  mornings: readonly DateKey[]
}

function householdOf(draw: Drawn): Household {
  const { payers, step, mayWait, second, standing, isJustChecked, held } = draw
  const { world: base } = draw
  const terms = [base.card, second] as const
  const dayOfPlan = (day: Day, to: number): DateKey => {
    if ("ahead" in day) return addDays(today, day.ahead)
    const { statementDay, dueDay } = terms[to === 0 ? 1 : 0]
    const date = addMonths(today, day.month, day.on === "due" ? dueDay : statementDay)
    return date > today ? date : addMonths(date, 1)
  }
  // A payment of a day that is over and that found nothing to pay takes it once the loan grows.
  const isToLoan = ({ to }: PlainPlan) => to === names.loan
  // What a loan still takes depends on whether the payment before it was made.
  const asUsed = (plan: PlainPlan): PlainPlan =>
    mayWait && !isToLoan(plan) ? plan : { ...plan, is: "open" }
  const { plans: settled } = timePassed({ ...base, plans: base.plans.map(asUsed) })
  const foundNothing = settled.filter((plan) => {
    return isToLoan(plan) && plan.is === "open" && plan.due < today
  })
  const mayGrow = ({ due }: PlainPlan) => !foundNothing.some((one) => one.due < due)
  const cardOf = (to: number) => (to === 0 ? other : names.card)
  const plans: PlainPlan[] = [
    ...base.plans
      // Money that comes in joins a balance only once a person says that it is there.
      .filter(({ from, to }) => from !== null && !(counts(to && idOf(to)) && !counts(idOf(from))))
      .filter((plan) => plan.from !== names.loan || mayGrow(plan))
      .map((plan) => {
        const ahead = daysBetween(today, plan.due)
        return ahead > 0 ? { ...plan, due: addDays(today, ahead * step) } : plan
      }),
    ...draw.payments.map(({ from, amount, day, to, is }, index) => ({
      ...{ name: `Payment ${String(index)}`, from, amount, is, to: cardOf(to) },
      due: dayOfPlan(day, to),
    })),
    ...draw.charges.map(({ amount, day, to }, index) => ({
      ...{
        name: `Charge ${String(index)}`,
        from: cardOf(to),
        to: null,
        amount,
        is: "open" as const,
      },
      due: dayOfPlan(day, to),
    })),
  ].map(asUsed)

  const readsOf = (name: string, amount: number) => {
    const account = base.accounts[name]
    return account && { [name]: { ...account, read: { ...account.read, amount } } }
  }
  const poor = held && { ...readsOf(names.bank, held.bank), ...readsOf(names.cash, held.cash) }
  const world: PlainWorld = { ...base, plans, accounts: { ...base.accounts, ...poor } }
  const rows = startOfWorld(world)
  const known = rows.cardStatements ?? []
  // Without its row a bill goes by the account that pays the card now.
  const last = billsOut(world)
    .slice(0, 1)
    .filter(({ day }) => !known.some(({ statementDate }) => statementDate === day))
    .map(({ day: statementDate, due: dueDate, end: endsOn }) =>
      billRow(names.card, { statementDate, dueDate, endsOn, amount: 0, confirmed: false }),
    )
  const [older, since] = [idOf(payers[0]), idOf(payers[1])]
  // Until a bill is due it goes to the account that pays the card now, so nobody else is stored for it.
  const cardStatements = [...known, ...last].map((one) => ({
    ...one,
    paidFromId: one.dueDate < today ? older : null,
  }))
  const isOlderLeft = cardStatements.some(({ paidFromId }) => paidFromId !== null)
  const looks = world.card.reads.at(-1)
  const start: Start = {
    ...rows,
    accounts: [
      ...(rows.accounts ?? []).map((one) =>
        one.id === cards[0] ? { ...one, paidFromId: since } : one,
      ),
      cardRow(other, {
        ...{ position: 6, statementDay: second.statementDay, dueDay: second.dueDay },
        paidFromId: idOf(second.payer),
      }),
    ],
    balanceChecks: [
      ...(rows.balanceChecks ?? []),
      checkRow(other, second.owes * -100_00, { date: addDays(today, -40) }),
      ...(isJustChecked && looks
        ? [
            checkRow(names.card, looks.amount * -100, {
              ...{ date: today, checkedAt: momentOf(world) - 1 },
              id: idOf("Just checked"),
            }),
          ]
        : []),
    ],
    cardStatements,
    items: [...(rows.items ?? []), ...(standing === null ? [] : [standingRow(standing)])],
  }

  const end = addDays(today, nights)
  const again = standing === null ? [] : daysOf(standing).filter((day) => day <= end)
  const changes = new Set<DateKey>([...plans.map(({ due }) => due), ...again, end])
  for (let month = 0; month < 5; month++) {
    for (const { statementDay, dueDay } of terms) {
      changes.add(addMonths(today, month, statementDay)).add(addMonths(today, month, dueDay))
    }
  }
  const mornings = [...changes]
    .filter((day) => day >= today && day <= end)
    .toSorted()
    .map((day) => addDays(day, 1))
  const payments = [
    ...plans.flatMap(({ from, to, due: on, amount }) =>
      cards
        .filter((id) => to !== null && id === idOf(to))
        .map((cardId) => ({ cardId, from: idOf(from ?? ""), on, amount: amount * 100 })),
    ),
    ...(standing === null
      ? []
      : again.map((on) => ({
          ...{ cardId: cards[0], from: idOf(standing.from), on },
          amount: standing.amount * 100,
        }))),
  ]
  const isCard = (name: string | null) => name === names.card || name === other
  const waiting = plans
    .filter(({ is, from, to }) => is === "waits" && !isCard(from) && !isCard(to))
    .map(({ from, to, due: on, amount }) => ({
      ...{ from: idOf(from ?? ""), to: to === null ? null : idOf(to), on, amount: amount * 100 },
    }))
  return { world, start, payers: [isOlderLeft ? older : since, since], payments, waiting, mornings }
}

/** The days of a transfer that comes again and again. */
function daysOf({ startsOn, weeks }: NonNullable<Drawn["standing"]>): DateKey[] {
  const first = addDays(today, startsOn)
  return Array.from({ length: nights }, (_, index) =>
    weeks === null ? addMonths(first, Math.min(index, 11)) : addDays(first, index * weeks * 7),
  )
}

function standingRow({ from, amount, startsOn, weeks }: NonNullable<Drawn["standing"]>) {
  const first = addDays(today, startsOn)
  const day = Number(first.slice(-2))
  return itemRow("Standing", {
    ...{ entryKind: "move", label: "move", accountId: idOf(from), toAccountId: cards[0] },
    ...{ amount: amount * 100, startsOn: first },
    rule: weeks === null ? { repeats: "month", every: 1, day } : { repeats: "week", every: weeks },
  })
}

export const anyHousehold = drawn.map(householdOf)

export interface Morning {
  date: DateKey
  snapshot: MoneySnapshot
}

/** Lets the job run on each of the mornings. The first is today. */
export async function play({ world, start, mornings }: Household): Promise<Morning[]> {
  const app = await openMoney(start)
  app.clock.now = momentOf(world)
  const all: Morning[] = []
  for (const date of [today, ...mornings]) await wakeUp(app, date, all)
  return all
}

async function wakeUp(app: MoneyApp, date: DateKey, all: Morning[]) {
  app.clock.now += daysBetween(app.clock.today, date) * 86_400_000
  app.clock.today = date
  await runJob(app)
  all.push({ date, snapshot: await app.snapshot() })
}

export const holdsIn = ({ accounts }: MoneySnapshot, id: string): number =>
  accounts.find(({ account }) => account.id === id)?.balance ?? Number.NaN

/** What each account holds at the end of the days ahead, as the horizon says it. */
export function saidOf(snapshot: MoneySnapshot, until: DateKey) {
  const days = project(snapshot, daysBetween(snapshot.today, until))
  const ids = [bank, cash, savings, ...cards]
  const held = Object.fromEntries(ids.map((id) => [id, holdsIn(snapshot, id)]))
  return new Map(
    days.map(({ date, movements, balance }) => {
      for (const movement of movements) {
        if (movement.of === "item" && movement.awaited) continue
        for (const { accountId, amount } of movement.effects) {
          const before = held[accountId]
          if (before !== undefined) held[accountId] = before + amount
        }
      }
      return [date, { ...held, balance }]
    }),
  )
}
export type Held = Record<string, number> & { balance: number }

/**
 * What was due on a card by the evening before, and still waits for a person: the bill once its day
 * is over, and until then what is left of the one before. If that was over on the day `since` which
 * the horizon was read, it was on the next bill already, and nothing of it waits before that is due.
 */
function waitsOn(facts: CardFacts, morning: DateKey, since: DateKey): number {
  const evening = addDays(morning, -1)
  const [last, before] = [facts.bills.at(-1), facts.bills.at(-2)]
  const own = cardBills(facts, morning).at(-1)
  if (last === undefined || own?.statementDate !== last.statementDate) {
    return 0
  }
  const { left, taken, paid } = own
  if (taken > 0 || last.dueDate <= evening) return left
  if (before === undefined || before.endsOn < since) return 0
  // Seen from its own last day, as nothing is left on it once the next one is out.
  const isPaid = cardBills(facts, morning).some((one) => one.taken > 0)
  const seen = cardBills({ ...facts, bills: [before] }, before.endsOn).at(-1)
  const rest = isPaid ? 0 : (seen?.left ?? 0)
  return Math.min(left, Math.max(0, rest - paid))
}

/**
 * How much of a card waited on an evening and is not planned to be paid either: by payments to come,
 * until time settles the bill that it is on by then. Only payments up to `until` are known. Nobody
 * can say whether one counts that is asked about in the end, so there is a least and a most.
 */
export function leftWaiting(
  { payments }: Household,
  cardId: string,
  { since, until, after }: { since: DateKey; until: DateKey; after: readonly Morning[] },
): { least: number; most: number } {
  let evening: DateKey | null = null
  let [least, most] = [0, 0]
  for (const { date, snapshot } of after) {
    const facts = snapshot.cards.find(({ accountId }) => accountId === cardId)
    if (facts === undefined) break
    const now = addDays(date, -1)
    if (evening === null) {
      const rest = waitsOn(facts, date, since)
      ;[least, most] = [rest, rest]
    } else {
      const from = evening
      const isSettled = cardBills(facts, date).some(({ taken, dueDate }) => {
        return taken > 0 && dueDate > from
      })
      if (isSettled) break
      const paid = payments
        .filter((one) => one.cardId === cardId && one.on > from && one.on <= now && one.on <= until)
        .reduce((sum, { amount }) => sum + amount, 0)
      least = Math.max(0, least - paid)
      if (!isAsked(snapshot)) most = Math.max(0, most - paid)
    }
    if (most === 0) break
    evening = now
  }
  return { least, most }
}

/** Whether something of a card stands open until somebody says what became of it. */
export const isAsked = ({ items }: MoneySnapshot): boolean =>
  items.some(
    ({ item, settlements }) =>
      cards.some((id) => id === item.toAccountId || id === item.accountId) &&
      settlements.some(({ result }) => result === "reopened"),
  )

/** Whether the bill of a card is late and waits for a person. */
export const isLate = ({ cards, today }: MoneySnapshot): boolean =>
  cards
    .flatMap((facts) => cardBills(facts, today))
    .some(({ left, dueDate }) => left > 0 && dueDate < today)

/** The warning about one account, from what the two that count hold on each day. */
export function plainShort(
  path: readonly { date: DateKey; held: Record<string, number> }[],
): Omit<AccountShort, "from">[] {
  const found = [bank, cash].map((id) => {
    const all = path.map(({ date, held }) => ({ date, amount: held[id] ?? Number.NaN }))
    const first = all.find(({ amount }) => amount < 0)
    return { id, lowest: Math.min(...all.map(({ amount }) => amount)), first, now: all[0]?.amount }
  })
  return found.flatMap(({ id, lowest, first, now = 0 }) => {
    const spare = found.find((one) => one.id !== id)?.lowest ?? 0
    // Cash below zero today is a withdrawal that was forgotten.
    if (first === undefined || (id === cash && now < 0) || spare < -lowest) return []
    return [{ accountId: id, date: first.date, amount: -first.amount, toMove: -lowest }]
  })
}
