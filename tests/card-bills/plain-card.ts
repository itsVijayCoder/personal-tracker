/*
 * A second answer to what the bills of a card are, from the text of the rule and from nothing in
 * `src`. It walks through the days one after the other. It is slow and plain on purpose, so that a
 * reader can hold it beside the text.
 */

/** A day as YYYY-MM-DD. Two of them compare as texts. */
type Day = `${number}-${number}-${number}`

/** Something on the card, in rupees. */
export interface PlainEntry {
  what: "bought" | "came back" | "was paid to it"
  amount: number
  day: Day
  /** Its place in the order in which things were typed. */
  typed: number
  /** Of a payment: somebody said that it is not for the bill. */
  isForElse: boolean
  /** A check of the same day held it already, of the card and of the bank. */
  isInCheck: boolean
  isInBankCheck: boolean
  /** It came from an account that is not the bank of this story. */
  isFromElse?: boolean
  /** A charge that this statement left for the next one. */
  leftOutOf: Day | null
}
interface PlainCheck {
  day: Day
  /** What the card owed, or the bank held. */
  amount: number
  typed: number
  /** The day on which it was typed, for a statement often a later one. */
  typedOn: Day
}
/** What holds for a card from a day on. */
interface PlainTerms {
  from: Day
  statementDay: number
  dueDay: number
  /** Whether the bank of this story pays it, and not some other account. */
  isPaidByBank: boolean
}

export interface PlainFacts {
  today: Day
  /** The oldest first. */
  terms: readonly PlainTerms[]
  entries: readonly PlainEntry[]
  checks: readonly PlainCheck[]
  /** The real statements that somebody confirmed. */
  confirmed: readonly PlainCheck[]
  /** The bills of which somebody said: "It has not gone out yet". */
  notOut: readonly Day[]
  bank: PlainCheck
}
export interface PlainAnswer {
  bank: number
  /** What the card holds, below zero for what it owes. */
  card: number
  /** What is assumed for the last two bills. */
  assumed: { day: Day; amount: number }[]
  /** What is left on the bill that is open. */
  left: number
}

const known = new Map<string, Day>()
/** Another day. */
export function next(day: Day, by = 1): Day {
  const key = `${day} ${String(by)}`
  const found = known.get(key)
  if (found !== undefined) return found
  const date = new Date(Date.parse(day) + by * 86_400_000).toISOString().slice(0, 10) as Day
  known.set(key, date)
  return date
}
const dayOfMonth = (day: Day) => Number(day.slice(8))
const later = (one: Day, other: Day) => (one > other ? one : other)

function firstDay(from: Day, isIt: (day: Day) => boolean): Day {
  let day = from
  while (!isIt(day)) day = next(day)
  return day
}
function days(from: Day, until: Day): Day[] {
  const all: Day[] = []
  for (let day = from; day <= until; day = next(day)) all.push(day)
  return all
}

/** What held for the card on a day. */
function termsOn({ terms }: Pick<PlainFacts, "terms">, day: Day): PlainTerms {
  const found = terms.findLast(({ from }) => from <= day) ?? terms[0]
  if (found === undefined) throw new Error("a card without terms")
  return found
}

interface Bill {
  day: Day
  due: Day
  /** Its last day. What is not paid by then is on the next bill. */
  end: Day
}

/** One bill after the other, from long before anything happened, up to the last one that is out. */
export function billsOf(facts: Pick<PlainFacts, "terms" | "today">, first: Day): Bill[] {
  const isStatement = (day: Day) => termsOn(facts, day).statementDay === dayOfMonth(day)
  const bills: Bill[] = []
  let day = firstDay(next(first, -100), isStatement)
  while (day < facts.today) {
    const { dueDay } = termsOn(facts, day)
    const due = firstDay(next(day), (one) => dayOfMonth(one) === dueDay)
    const end = firstDay(later(due, next(day, 7)), isStatement)
    bills.push({ day, due, end })
    day = end
  }
  return bills
}

/** The day that an entry has on the card. */
export function dayOf(
  { day, typed, isInCheck, leftOutOf }: PlainEntry,
  { confirmed }: Pick<PlainFacts, "confirmed">,
): Day {
  if (leftOutOf !== null) return next(leftOutOf)
  const statement = confirmed.find((one) => one.day === day)
  const wasMissing = statement !== undefined && typed > statement.typed && !isInCheck
  return wasMissing ? next(day) : day
}

const firstOf = ({ entries, checks, confirmed, today }: PlainFacts): Day =>
  [...entries, ...checks, ...confirmed].map(({ day }) => day).toSorted()[0] ?? today

/** What the card owes at the end of each day, once somebody has looked at it. */
function owedByDay(
  facts: PlainFacts,
  guesses: PlainAnswer["assumed"],
  /** The bill whose own payment is being worked out: a look that had seen it says nothing of it. */
  bill?: Bill,
): Map<Day, number> {
  const { entries, checks, confirmed, today } = facts
  const looks = [...checks, ...confirmed].filter(
    (one) => bill === undefined || one.day !== bill.due || one.typedOn <= bill.due,
  )
  const byDay = new Map<Day, number>()
  let owed: number | null = null
  for (const day of days(firstOf(facts), today)) {
    const change = (some: readonly PlainEntry[]) =>
      some.reduce((sum, one) => sum + (one.what === "bought" ? one.amount : -one.amount), 0)
    const ofDay = entries.filter((one) => dayOf(one, facts) === day)
    const guessed = guesses.find((one) => one.day === day)?.amount ?? 0
    const look = looks.filter((one) => one.day === day).toSorted((a, b) => b.typed - a.typed)[0]
    if (look === undefined) {
      if (owed !== null) owed += change(ofDay) - guessed
    } else {
      const since = ofDay.filter(
        (one) => one.day === day && one.typed > look.typed && !one.isInCheck,
      )
      // It is made once the day is over, so a look at the card on that day has not seen it.
      owed = look.amount + change(since) - (look.typedOn <= day ? guessed : 0)
    }
    if (owed !== null) byDay.set(day, owed)
  }
  return byDay
}

/** What was there to pay of a bill up to a day, by what the card owed on each day since. */
function dueUntil(last: Day, bill: Bill, facts: PlainFacts, owed: Map<Day, number>): number {
  const atFirst =
    facts.confirmed.find(({ day }) => day === bill.day)?.amount ?? owed.get(bill.day) ?? null
  if (atFirst === null) return 0
  let lowest = atFirst
  let back = 0
  for (const day of days(next(bill.day), last < facts.today ? last : facts.today)) {
    for (const one of facts.entries) {
      if (one.what === "was paid to it" && dayOf(one, facts) === day) back += one.amount
    }
    const now = owed.get(day)
    if (now !== undefined) lowest = Math.min(lowest, now + back)
  }
  return Math.max(0, lowest)
}

function paidOf({ day: first, end }: Bill, facts: PlainFacts): number {
  return facts.entries
    .filter((one) => one.what === "was paid to it" && !one.isForElse)
    .filter((one) => dayOf(one, facts) > first && dayOf(one, facts) <= end)
    .reduce((sum, { amount }) => sum + amount, 0)
}

export function plainCard(facts: PlainFacts): PlainAnswer {
  const { today, notOut, bank, entries } = facts
  const assumed: PlainAnswer["assumed"] = []
  let left = 0
  for (const bill of billsOf(facts, firstOf(facts)).slice(-2)) {
    const paid = paidOf(bill, facts)
    const atDue = dueUntil(bill.due, bill, facts, owedByDay(facts, assumed, bill))
    const isTaken = bill.due < today && atDue > 0 && paid === 0 && !notOut.includes(bill.day)
    const owed = owedByDay(facts, assumed)
    // Only the newer one can be open, so the last time round says it.
    left = isTaken
      ? 0
      : Math.max(0, Math.min(dueUntil(today, bill, facts, owed) - paid, owed.get(today) ?? 0))
    if (isTaken) assumed.push({ day: bill.due, amount: atDue })
  }
  const gone = entries.filter(
    (one) =>
      one.what === "was paid to it" &&
      one.isFromElse !== true &&
      (one.day > bank.day ||
        (one.day === bank.day && one.typed > bank.typed && !one.isInBankCheck)),
  )
  const guessed = assumed.filter(
    ({ day }) =>
      termsOn(facts, day).isPaidByBank &&
      (day > bank.day || (day === bank.day && bank.typedOn <= day)),
  )
  return {
    bank: [...gone, ...guessed].reduce((sum, { amount }) => sum - amount, bank.amount),
    card: 0 - (owedByDay(facts, assumed).get(today) ?? 0),
    assumed,
    left,
  }
}
