import type { Loan } from "../../src/modules/money/domain"
import type { DateKey } from "../../src/shared/date"

/*
 * What a loan holds, worked out slowly: one day after the other, from the rule in spec section 5. It
 * shares no code with `src`, only the shape of what a loan costs.
 *
 * Interest is added on each payment day, on what is owed just before that day's payment: a twelfth of
 * the yearly rate for a whole month, and by the day for any other time. Where payment days are left
 * out before the next one, as the terms of it begin later, each day on which the loan changes is such a
 * day too. So each amount costs for its own days there.
 */

export interface PlainMove {
  on: DateKey
  /** Above zero what is paid to it, below what it gives. */
  change: number
  /** It is planned, so it never pays more than is owed on its day. */
  isPlanned?: boolean
}
export interface PlainDay {
  day: DateKey
  /** Below zero when more was paid than was owed. */
  owed: number
  /** All the interest that was added until then. */
  interest: number
  /** What the planned ones of this day took or gave, in their order. */
  moved: readonly number[]
}

const numberOf = (day: DateKey) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000)
const dateOf = (number: number) =>
  new Date(number * 86_400_000).toISOString().slice(0, 10) as DateKey
const dayIn = (day: DateKey) => Number(day.slice(8))
const monthIn = (day: DateKey) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7))
const isLastOfMonth = (day: DateKey) => dateOf(numberOf(day) + 1).endsWith("-01")

/** The terms by which interest is added on a day, if it is a day for that. */
function termsOn({ earlier, ...now }: Loan, day: DateKey) {
  const all = [...earlier, { ...now, until: null }]
  const held = all.find(({ until }) => until === null || day <= until)
  if (held === undefined || (held.since !== null && day < held.since)) return null
  return day === held.since || dayIn(day) === held.paymentDay ? held : null
}

/** The terms of the next such day, when a payment day of theirs is left out before it. */
function termsOfGap(loan: Loan, from: number, day: number) {
  let next = day + 1
  let terms = termsOn(loan, dateOf(next))
  while (terms === null) terms = termsOn(loan, dateOf(++next))
  for (let one = from + 1; one < next; one++) {
    if (dayIn(dateOf(one)) === terms.paymentDay) return terms
  }
  return null
}

function costs(from: DateKey, to: DateKey, owed: number, rateBps: number | null) {
  const isSameDay = dayIn(from) === dayIn(to) || (isLastOfMonth(to) && dayIn(from) > dayIn(to))
  const perYear = Math.max(0, owed) * (rateBps ?? 0)
  return monthIn(to) - monthIn(from) === 1 && isSameDay
    ? Math.round(perYear / 120_000)
    : Math.round((perYear * (numberOf(to) - numberOf(from))) / 3_650_000)
}

/** Every day from a look at the loan on, for ever. What moved on that day comes after the look. */
export function* plainLoan(
  loan: Loan,
  { date, owed: seen }: { date: DateKey; owed: number },
  moves: readonly PlainMove[],
): Generator<PlainDay, never> {
  let [owed, from, interest] = [seen, numberOf(date), 0]
  for (let number = from; ; number++) {
    const day = dateOf(number)
    const today = moves.filter(({ on }) => on === day)
    // A planned payment that finds nothing to pay changes nothing.
    const isChange = ({ change, isPlanned }: PlainMove) =>
      change < 0 || (change > 0 && (!isPlanned || owed > 0))
    if (number > from) {
      const terms =
        termsOn(loan, day) ?? (today.some(isChange) ? termsOfGap(loan, from, number) : null)
      if (terms !== null) {
        const more = costs(dateOf(from), day, owed, terms.rateBps)
        owed += more
        interest += more
        from = number
      }
    }
    const moved: number[] = []
    for (const { change, isPlanned = false } of today) {
      const is = isPlanned && change > 0 ? Math.min(change, Math.max(0, owed)) : change
      owed -= is
      if (isPlanned) moved.push(is)
    }
    yield { day, owed, interest, moved }
  }
}
