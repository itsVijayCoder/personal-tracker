import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import {
  accountsShort,
  type MoneySettings,
  type MoneySnapshot,
  safeToSpend,
  windowOf,
} from "../../src/modules/timeline/domain"
import { addDays, type DateKey } from "../../src/shared/date"
import { cases, time } from "../properties/check-rows"
import {
  anyHousehold,
  bank,
  cards,
  cash,
  counts,
  type Held,
  holdsIn,
  type Household,
  isAsked,
  isLate,
  leftWaiting,
  type Morning,
  plainShort,
  play,
  saidOf,
  savings,
} from "./nights"
import { today } from "./random-world"

/*
 * The horizon says today what the app will show on each later day if nobody does anything, and the
 * scheduled job is the judge. What is left out, and why:
 *
 * - Income, and what comes from an account that does not count: "it joins no balance until it is
 *   confirmed" (spec 5, "Items and occurrences").
 * - A payment to a card that itself waits for an answer: it stays on the horizon beside the whole
 *   bill until somebody says, so less is shown and never more ("What becomes of a card bill in the
 *   days ahead").
 * - A bill that waits, when another account pays the card since: it is asked of one account and may
 *   be settled by the other, so later days may turn out higher and never lower (the same).
 * - Safe to spend from payday on, and the warning about one account after it: both look at the days
 *   up to payday only.
 * - Money planned out of a loan after a day on which a payment to it was missed: a payment that had
 *   found nothing to pay takes it then. It has to be typed with a past day, for a loan that owes
 *   nothing, as the job settles each day the night after it and a look at the loan the others.
 * - A due day after the next statement day: there is none, as a bill ends on the first statement day
 *   that is not before it is due.
 */

/** Which money pays the cards, and the next payday. */
const home = fc.record({
  cardsPaidFrom: fc.constantFrom<MoneySettings["cardsPaidFrom"]>("now", "next"),
  payday: fc.integer({ min: 7, max: 60 }).map((days) => addDays(today, days)),
})
type Home = typeof home extends fc.Arbitrary<infer T> ? T : never

const withHome = (snapshot: MoneySnapshot, { cardsPaidFrom, payday }: Home): MoneySnapshot => ({
  ...snapshot,
  settings: { ...snapshot.settings, cushion: 0, cardsPaidFrom },
  mainIncome: { payday, late: null },
})

/** How often each kind of evening was looked at. */
const seen = { evenings: 0, waiting: 0, asked: 0, short: 0, figures: 0 }

describe("the horizon, overnight", () => {
  it("is what the app shows later when nobody does anything", time, async ({ annotate }) => {
    await fc.assert(
      fc.property(anyHousehold, home, fc.nat(), async (household, home, from) => {
        const mornings = await play(household)
        // Said today, and once more on some morning after.
        for (const start of [mornings[0], mornings[1 + (from % (mornings.length - 1))]]) {
          if (start === undefined) continue
          const path = comparedDays(household, mornings, start)
          if (start.date < home.payday) compareShort(household, mornings, { ...start, home, path })
        }
        // Safe to spend never falls by itself, up to payday.
        const figures = mornings
          .filter(({ date, snapshot }) => date < home.payday && !isAsked(snapshot))
          .map(({ date, snapshot }) => ({ date, raw: safeToSpend(withHome(snapshot, home)).raw }))
        seen.figures += figures.length
        expect(figures).toEqual(figures.toSorted((a, b) => a.raw - b.raw))
      }),
      // Each is looked at on some thirty evenings, two times.
      { numRuns: Math.ceil(cases / 20) },
    )
    await annotate(JSON.stringify(seen))
  })
})

/** What each account held on some evenings, once the horizon was right about them. */
type Path = readonly { date: DateKey; held: Held }[]

/** Two that count share what waits, so only another one can settle what they are asked for. */
const hasOnePayer = ({ payers }: Household) => payers[0] === payers[1] || payers.every(counts)

/** Compares each evening that was said on one morning with what the accounts hold by the job. */
function comparedDays(
  household: Household,
  mornings: readonly Morning[],
  { date: since, snapshot }: Morning,
): Path {
  const until = addDays(mornings.at(-1)?.date ?? today, -1)
  const said = saidOf(snapshot, until)
  /** The most that waited on each card so far, as each may have waited at another time. */
  let waited = cards.map(() => 0)
  const path = [{ date: since, held: heldIn(snapshot) }]
  if (!mornings.some(({ date }) => date === addDays(since, 1))) {
    path.push({ date: since, held: withoutWaiting(heldIn(snapshot), household, since) })
  }
  for (const { date, snapshot: then } of mornings.filter(({ date }) => date > since)) {
    const evening = addDays(date, -1)
    const about = `said on ${since} of ${evening}`
    const line = said.get(evening)
    if (line === undefined) throw new Error("no such day")
    const now = withoutWaiting(heldIn(then), household, evening)
    seen.evenings++
    if (isAsked(snapshot) || isAsked(then)) {
      seen.asked++
      expect(line.balance, about).toBeLessThanOrEqual(now.balance)
      continue
    }
    const after = mornings.filter((one) => one.date >= date)
    const waits = cards.map((id) => leftWaiting(household, id, { since, until, after }))
    const waiting = waits.reduce((sum, { most }) => sum + most, 0)
    if (waiting > 0) seen.waiting++
    waited = waited.map((before, index) => Math.max(before, waits[index]?.most ?? 0))
    if (hasOnePayer(household) && waits.every(({ least, most }) => least === most)) {
      expect(line, about).toEqual(withRestsPaid(now, then, waits))
      path.push({ date: evening, held: now })
      continue
    }
    expect(line.balance, about).toBeLessThanOrEqual(now.balance)
    // What waits is on the bill that the account of today pays, so that one is warned.
    if (household.payers.every(counts)) {
      for (const id of [bank, cash]) {
        expect(holds(line, id), `${about}, ${id}`).toBeLessThanOrEqual(holds(now, id))
      }
    }
    // A bill of the bank stays off it, also when savings have paid it with their next one: while it
    // waits the bank is still asked for it.
    expect(line.balance, about).toBeGreaterThanOrEqual(
      waited.reduce((left, rest) => left - rest, now.balance),
    )
    if (waiting === 0 && counts(household.payers[1])) {
      expect(line.balance, about).toBe(now.balance)
    }
  }
  return path
}

const holds = (held: Partial<Held>, id: string) => held[id] ?? Number.NaN

/** What waits on a card has left the horizon on the day on which it was due. */
function withRestsPaid(held: Held, then: MoneySnapshot, waits: readonly { most: number }[]): Held {
  const paid = { ...held }
  cards.forEach((id, index) => {
    const rest = waits[index]?.most ?? 0
    if (rest === 0) return
    const payer = payerOf(then, id)
    paid[payer] = (paid[payer] ?? 0) - rest
    paid[id] = (paid[id] ?? 0) + rest
    if (counts(payer)) paid.balance -= rest
  })
  return paid
}

/** The warning about one account, where each day until payday is known. */
function compareShort(
  household: Household,
  mornings: readonly Morning[],
  { date: since, snapshot, home, path }: Morning & { home: Home; path: Path },
) {
  if (!hasOnePayer(household) || isAsked(snapshot) || isLate(snapshot)) return
  const known = withHome(snapshot, home)
  const { to } = windowOf(known)
  const isKnown = mornings
    .filter(({ date }) => date > since && date <= addDays(to, 1))
    .every(({ date, snapshot }) => {
      const after = mornings.filter((one) => one.date >= date)
      const rest = (id: string) => leftWaiting(household, id, { since, until: to, after })
      return !isAsked(snapshot) && cards.every((id) => rest(id).most === 0)
    })
  if (!isKnown) return
  const short = accountsShort(known).map(({ accountId, date, amount, toMove }) => {
    return { accountId, date, amount, toMove }
  })
  expect(short, `short on ${since}`).toEqual(plainShort(path.filter(({ date }) => date <= to)))
  seen.short += short.length
}

/** What waits for a person has left the horizon by its day. In truth it is there still. */
function withoutWaiting(before: Held, { waiting }: Household, by: DateKey): Held {
  const held = { ...before }
  for (const { from, to, on, amount } of waiting) {
    if (on > by) continue
    if (held[from] !== undefined) held[from] -= amount
    if (to !== null && held[to] !== undefined) held[to] += amount
    if (counts(from)) held.balance -= amount
    if (counts(to)) held.balance += amount
  }
  return held
}

const payerOf = ({ accounts }: MoneySnapshot, id: string): string => {
  const account = accounts.find((one) => one.account.id === id)?.account
  return (account?.holder === "me" && account.card?.paidFromId) || ""
}

function heldIn(snapshot: MoneySnapshot): Held {
  const held = Object.fromEntries(
    [bank, cash, savings, ...cards].map((id) => [id, holdsIn(snapshot, id)]),
  )
  return { ...held, balance: holdsIn(snapshot, bank) + holdsIn(snapshot, cash) }
}
