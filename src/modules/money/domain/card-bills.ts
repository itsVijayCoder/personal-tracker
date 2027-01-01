import { addDays, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import type { CardAccount } from "./account"
import { type BillDays, billOfTerms, lastBills } from "./bill-days"
import { type CardDay, type CardFacts, type FactChange, isGuess } from "./card-facts"
import { changeOf } from "./effect"
import type { Entry } from "./entry"
import { nextOn } from "./month-day"
import { daysLate } from "./next-bill"

/** A bill of a card as the facts of today make it. */
export interface CardBill extends BillDays {
  accountId: string
  /** What was owed at the end of its statement day, below zero for a card in credit. */
  amount: Paise
  /** What people paid of it. */
  paid: Paise
  /** What is still to be paid. Only the newer bill can be open. */
  left: Paise
  /** What the app takes as paid on the due day, as nobody has said anything else. */
  taken: Paise
}

/** What a card owed at the end of a day on which something happened. */
interface OwedDay {
  date: DateKey
  /** Null as long as nobody had looked at the card. */
  owed: Paise | null
  /** What was moved to the card on that day. */
  moved: Paise
}

const byDay = (a: CardDay, b: CardDay) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)

/** What the card owed on each of its days, in order. Each look at it starts anew. */
function owedOn({ looks }: Pick<CardFacts, "looks">, days: readonly CardDay[]): OwedDay[] {
  const all: OwedDay[] = []
  let owed: Paise | null = null
  let [at, look] = [0, 0]
  for (;;) {
    const [day, next] = [days[at]?.date, looks[look]?.date]
    const date = day === undefined || (next !== undefined && next < day) ? next : day
    if (date === undefined) return all
    let seen = 0
    for (let one = looks[look]; one?.date === date; one = looks[++look]) {
      owed = one.owed
      seen++
    }
    let moved = 0
    for (let one = days[at]; one?.date === date; one = days[++at]) {
      moved += one.paid + one.paidElse
      if (owed !== null && one.after >= seen) owed -= one.change
    }
    all.push({ date, owed, moved })
  }
}

/** What the card owed at the end of a day. */
const owedAt = (all: readonly OwedDay[], day: DateKey): Paise | null =>
  all.findLast(({ date }) => date <= day)?.owed ?? null

/**
 * What there was to pay of a bill up to a day: the least that the card owed at the end of any day
 * since, had nothing been moved to it. So what comes back takes first what was bought since, and
 * then lowers the bill.
 */
function dueUntil(last: DateKey, atFirst: Paise, all: readonly OwedDay[], from: DateKey): Paise {
  let [lowest, moved] = [atFirst, 0]
  for (const one of all) {
    if (one.date <= from || one.date > last) continue
    moved += one.moved
    if (one.owed !== null) lowest = Math.min(lowest, one.owed + moved)
  }
  return Math.max(0, lowest)
}

/** What the app takes as paid for a bill, as something that happened. */
function takenDay({ looks }: CardFacts, bill: CardFacts["bills"][number], taken: Paise): CardDay {
  const { dueDate: date, overAt } = bill
  const after = looks.filter((look) => look.date === date && look.checkedAt < overAt).length
  return { date, after, change: taken, paid: 0, paidElse: 0 }
}

/**
 * The last bills of a card, the older one first, from the facts alone. Each is worked out from the
 * start every time, so the order in which things were typed means nothing.
 *
 * What is taken as paid for the older one is in the amount of the newer one. A bill without a look at
 * the card before it is not known, and left out.
 */
export function cardBills(facts: CardFacts, today: DateKey): readonly CardBill[] {
  const { accountId, bills, looks } = facts
  let days = facts.days.toSorted(byDay)
  const last = bills.at(-1)
  return bills.flatMap((bill): readonly CardBill[] => {
    const { overAt, ...own } = bill
    const { statementDate, dueDate, endsOn } = own
    const all = owedOn(facts, days)
    const amount = owedAt(all, statementDate)
    if (amount === null) return []

    const paid = days
      .filter(({ date }) => date > statementDate && date <= endsOn)
      .reduce((sum, day) => sum + day.paid, 0)
    // A look at the card about the due day that was made later has seen the payment already.
    const isLate = ({ date, checkedAt }: (typeof looks)[number]) =>
      date === dueDate && checkedAt >= overAt
    const atDue = looks.some(isLate)
      ? owedOn({ looks: looks.filter((look) => !isLate(look)) }, days)
      : all
    const isOver = dueDate < today && paid === 0 && !bill.reopened
    const taken = isOver ? dueUntil(dueDate, amount, atDue, statementDate) : 0
    if (taken > 0) days = [...days, takenDay(facts, bill, taken)].sort(byDay)

    const isOpen = taken === 0 && bill === last
    const due = isOpen ? dueUntil(today, amount, all, statementDate) : 0
    const left = Math.max(0, Math.min(due - paid, owedAt(all, today) ?? 0))
    return [{ ...own, accountId, amount, paid, left, taken }]
  })
}

/**
 * The same facts without what is older than the bills. All of it is in what the card owed when the
 * first of them was made, so whoever asks for many days does not go through the years each time.
 */
export function withoutOldDays(facts: CardFacts): CardFacts {
  const date = facts.bills[0]?.statementDate
  if (date === undefined) return facts
  const owed = owedAt(owedOn(facts, facts.days.toSorted(byDay)), date)
  if (owed === null) return facts
  const isLater = (one: { date: DateKey }) => one.date > date
  const seen = { date, owed, checkedAt: 0, ofStatement: false }
  return {
    ...facts,
    looks: [seen, ...facts.looks.filter(isLater)],
    days: facts.days.filter(isLater),
  }
}

/**
 * The facts of a card on the morning after its newest bill is over: the next one is out, by what the
 * card says now, and what was taken as paid for one before the last two is an entry like any other.
 */
export function withNextBill(
  account: Pick<CardAccount, "card">,
  facts: CardFacts,
  endsOn: DateKey,
): CardFacts {
  // Nobody can have looked at the card on a due day to come, so its moment means nothing.
  const next = { ...billOfTerms(account, endsOn), overAt: 0 }
  const old = facts.bills.slice(0, 1 - lastBills)
  const known = cardBills(facts, endsOn)
  const settled = old.flatMap((bill) => {
    const taken = known.find((one) => one.statementDate === bill.statementDate)?.taken ?? 0
    return taken > 0 ? [takenDay(facts, bill, taken)] : []
  })
  const bills = [...facts.bills.slice(1 - lastBills), next]
  const tookBefore = [...facts.tookBefore, ...settled.map(({ date }) => date)]
  return { ...facts, bills, tookBefore, days: [...facts.days, ...settled] }
}

/**
 * What brings the assumed payments of a card to what the facts say. The server stores it with
 * everything that touches a card, and both add it to what they read. Without a change it is empty.
 */
export function followBills(
  facts: CardFacts,
  assumed: readonly Entry[],
  today: DateKey,
): readonly FactChange[] {
  const { accountId } = facts
  const bills = cardBills(facts, today)
  const guesses = assumed.filter((entry) => isGuess(entry, facts))
  return facts.bills.flatMap(({ statementDate, dueDate, paidFromId, overAt }) => {
    const [first, ...others] = guesses.filter(({ date }) => date === dueDate)
    const amount = bills.find((bill) => bill.statementDate === statementDate)?.taken ?? 0
    const gone = others.map((before) => ({ before }))
    if (amount === 0) return first === undefined ? gone : [{ before: first }, ...gone]
    const isRight =
      first?.amount === amount && first.accountId === paidFromId && first.enteredAt === overAt
    if (isRight) return gone
    const after: Entry = {
      ...(first ?? guessFor(accountId, statementDate)),
      ...{ accountId: paidFromId, amount, date: dueDate, enteredAt: overAt },
    }
    return [{ before: first, after }, ...gone]
  })
}

const guessFor = (cardId: string, statementDate: DateKey) => ({
  ...{ id: `${cardId} ${statementDate}`, kind: "move" as const, toAccountId: cardId, note: "" },
  ...{ categoryId: null, goalId: null, itemId: null, assumed: true, nextBill: false },
  ...{ beforeCheck: false, toBeforeCheck: false, notForBill: false },
})

/** The bill of a card that waits to be paid. */
export const openBill = (bills: readonly CardBill[]): CardBill | undefined =>
  bills.findLast(({ left }) => left > 0)

export interface NextBill {
  statementDate: DateKey
  dueDate: DateKey
  amount: Paise
}

/** The bill that is still growing: what the card owes beyond the one that is open. */
export function nextBill(
  { card }: Pick<CardAccount, "card">,
  { bills }: Pick<CardFacts, "bills">,
  { owed, left }: { owed: Paise; left: Paise },
  today: DateKey,
): NextBill {
  const statementDate = bills.at(-1)?.endsOn ?? nextOn(card.statementDay, addDays(today, -1))
  return {
    statementDate,
    dueDate: nextOn(card.dueDay, statementDate),
    amount: Math.max(0, owed - left),
  }
}

/** The charges to ask about when the real statement is lower than the app's: "On this bill?" */
export const chargedLate = (
  entries: readonly Entry[],
  cardId: string,
  statementDate: DateKey,
): readonly Entry[] =>
  entries.filter(
    (entry) =>
      entry.date >= addDays(statementDate, -daysLate) &&
      entry.date <= statementDate &&
      changeOf(entry, cardId) < 0,
  )
