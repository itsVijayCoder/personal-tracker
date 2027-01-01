import * as fc from "fast-check"
import { expect, it } from "vitest"
import type { Entry } from "../../src/modules/money/domain"
import { balanceFrom } from "../../src/modules/money/domain/balance"
import { debtOf, safeToSpend } from "../../src/modules/timeline/domain"
import { plannedUntil } from "../../src/modules/timeline/domain/movements"
import { addDays, addMonths, type DateKey } from "../../src/shared/date"
import { runJob } from "../card-bills/play"
import {
  accountRow,
  checkRow,
  entryRow,
  idOf,
  itemRow,
  settlementRow,
  startCategories,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { checkFor } from "../helpers/check-balance"
import { type MoneyApp, openMoney } from "../memory/money-app"
import type { Start } from "../memory/world"
import { cases } from "../properties/check-rows"

/*
 * A loan that costs interest, with payments that nobody has confirmed. The loans of the other random
 * households cost nothing, as those are counted in whole rupees.
 */

const today: DateKey = "2026-12-25"
const looked = 50
const [bank, savings, loan] = [idOf("Main bank"), idOf("Savings"), idOf("Bike loan")]
const rupees = fc.integer({ min: 1, max: 30 }).map((some) => some * 100)
/** Two of the days more often than others, or two dates on one are too rare to meet in a short run. */
const back = fc.oneof(
  { weight: 3, arbitrary: fc.integer({ min: 0, max: looked - 1 }) },
  { weight: 2, arbitrary: fc.constantFrom(0, 7) },
)

const drawn = fc.record({
  owed: rupees,
  rateBps: fc.constantFrom(900, 1_200, 2_400, 3_600),
  monthly: fc.record({ amount: rupees, ago: back }),
  /** Once each: from an account to the loan, or out of it. Some did not happen on their day. */
  plans: fc.array(
    fc.record({
      ...{ amount: rupees, ago: back, waits: fc.nat(3).map((one) => one === 0) },
      from: fc.constantFrom(bank, bank, savings, savings, loan),
    }),
    { maxLength: 4 },
  ),
  /** What somebody typed: paid to it, or borrowed. */
  typed: fc.array(fc.record({ amount: rupees, ago: back, isPaid: fc.nat(3) }), { maxLength: 3 }),
})

const startOf = ({
  owed,
  rateBps,
  monthly,
  plans,
  typed,
}: typeof drawn extends fc.Arbitrary<infer T> ? T : never): Start => {
  const firstOn = addDays(today, -monthly.ago)
  const toLoan = { entryKind: "move", toAccountId: loan, categoryId: null } as const
  return {
    accountTypes: startTypes,
    categories: startCategories,
    accounts: [
      accountRow("Main bank"),
      accountRow("Savings", { position: 1, typeId: typeOf("Savings").id }),
      accountRow("Bike loan", { position: 2, typeId: typeOf("Loan").id }),
    ],
    balanceChecks: [
      checkRow("Main bank", 90_000_00, { date: addDays(today, -looked) }),
      checkRow("Savings", 90_000_00, { date: addDays(today, -looked) }),
      checkRow("Bike loan", owed * -100, { date: addDays(today, -looked) }),
    ],
    items: [
      itemRow("Loan payment", {
        ...{ ...toLoan, label: "loan", rateBps, amount: monthly.amount * 100, startsOn: firstOn },
        rule: { repeats: "month", every: 1, day: Number(firstOn.slice(8)) },
      }),
      ...plans.map(({ amount, ago, from }, index) =>
        itemRow(`Plan ${String(index)}`, {
          ...{ ...toLoan, label: "move", accountId: from, amount: amount * 100 },
          ...(from === loan && { toAccountId: savings }),
          ...{ rule: { repeats: "once" }, startsOn: addDays(today, -ago) },
        }),
      ),
    ],
    settlements: plans.flatMap(({ ago, waits }, index) =>
      waits && ago > 0
        ? [settlementRow(`Plan ${String(index)}`, addDays(today, -ago), { result: "reopened" })]
        : [],
    ),
    transactions: typed.map(({ amount, ago, isPaid }, index) =>
      entryRow(`Typed ${String(index)}`, {
        ...{ kind: "move", categoryId: null, amount: amount * 100, date: addDays(today, -ago) },
        ...(isPaid > 0
          ? { accountId: bank, toAccountId: loan }
          : { accountId: loan, toAccountId: savings }),
      }),
    ),
  }
}

const loanIn = async (app: MoneyApp) => {
  const found = (await app.snapshot()).accounts.find(({ account }) => account.id === loan)
  if (found === undefined) throw new Error("no loan")
  return found
}
type Paid = Pick<Entry, "itemId" | "date" | "amount" | "assumed">
const inOrder = (rows: readonly Paid[]) =>
  rows
    .map(({ itemId, date, amount, assumed }) => `${date} ${String(itemId)} ${amount} ${assumed}`)
    .toSorted()

/** Everything that was due by today, in the order in which it is paid. On one day a loan grows first. */
function dueIn({ items = [], settlements = [] }: Start) {
  const rankOf = (from: string) => (from === loan ? 0 : from === bank ? 1 : 2)
  return items
    .flatMap(({ rule, startsOn, ...item }) => {
      const months = rule.repeats === "month" ? [0, 1, 2] : [0]
      return months.map((month) => ({ ...item, due: addMonths(startsOn, month) }))
    })
    .filter(({ due }) => due <= today)
    .map((one) => {
      const waits = settlements.some(({ itemId, date }) => itemId === one.id && date === one.due)
      const order = `${rankOf(one.accountId)} ${one.id}`
      return { ...one, waits, order, isLeft: waits || one.due === today }
    })
    .toSorted((a, b) => (`${a.due} ${a.order}` < `${b.due} ${b.order}` ? -1 : 1))
}

const daysSince = (day: DateKey): DateKey[] =>
  day > today ? [] : [day, ...daysSince(addDays(day, 1))]

/**
 * What time makes of all that was due: always the first that takes anything, and it takes the most
 * that leaves the loan at nothing or below on its day and at the end of every day since. What
 * somebody typed may be more than was owed, and nothing is added to that.
 */
function paidByTime(
  start: Start,
  { account, check }: Awaited<ReturnType<typeof loanIn>>,
  typed: readonly Entry[],
): Entry[] {
  const all = [...typed]
  const open = dueIn(start).filter(({ isLeft }) => !isLeft)
  const paymentOf = ({
    id,
    accountId,
    toAccountId,
    amount: planned,
    due,
  }: (typeof open)[number]) => {
    const made = (amount: number) => ({
      ...entryRow(`${due} ${id}`, { kind: "move", accountId, toAccountId, date: due }),
      ...{ itemId: id, assumed: true, amount },
    })
    const isTooMuch = (amount: number) => {
      const holds = balanceFrom(account, check, [...all, made(amount)])
      return toAccountId === loan && daysSince(due).some((day) => holds(day) > 0)
    }
    let [most, tooMuch] = [0, planned + 1]
    while (tooMuch - most > 1) {
      const half = Math.floor((most + tooMuch) / 2)
      if (isTooMuch(half)) tooMuch = half
      else most = half
    }
    return made(most)
  }
  for (;;) {
    const payments = open.map(paymentOf)
    const next = payments.findIndex(({ amount }) => amount > 0)
    const payment = payments[next]
    if (payment === undefined) return all.slice(typed.length)
    all.push(payment)
    open.splice(next, 1)
  }
}

/**
 * What leaves today: what is due today, and what did not leave on its day. Each takes what others
 * leave of what is owed today, but nothing where the loan was cleared on its day or since.
 */
function paidToday(
  start: Start,
  { account, check }: Awaited<ReturnType<typeof loanIn>>,
  entries: readonly Entry[],
) {
  const holds = balanceFrom(account, check, entries)
  const owed = new Map(daysSince(check.date).map((day) => [day, 0 - holds(day)]))
  const paid: { id: string; due: DateKey; amount: number }[] = []
  let left = owed.get(today) ?? 0
  const given: Entry[] = []
  for (const one of dueIn(start).toSorted((a, b) => (a.order < b.order ? -1 : 1))) {
    if (!one.isLeft) continue
    const { id, due, amount: planned } = one
    if (one.accountId === loan) {
      // Whoever says that it was on its own day owes the interest since then too.
      const before = balanceFrom(account, check, [...entries, ...given])(today)
      const sides = { kind: "move", accountId: loan, toAccountId: savings } as const
      given.push(entryRow(`${due} ${id}`, { ...sides, amount: planned, date: due }))
      left += before - balanceFrom(account, check, [...entries, ...given])(today)
      paid.push({ id, due, amount: planned })
      continue
    }
    const wasCleared = one.waits && daysSince(due).some((day) => (owed.get(day) ?? 0) <= 0)
    const amount = wasCleared ? 0 : Math.max(0, Math.min(planned, left))
    left -= amount
    if (amount > 0) paid.push({ id, due, amount })
  }
  return { paid, left: Math.max(0, left) }
}
const runs = Math.ceil(cases / 20)

it("time pays no more to a loan than is owed", { timeout: 10_000 + runs * 100 }, async () => {
  const seen = new Set<string>()
  await fc.assert(
    fc.property(drawn, async (household) => {
      const start = startOf(household)
      const app = await openMoney(start)
      app.clock.today = today
      const [early, safe] = [await app.snapshot(), safeToSpend(await app.snapshot())]
      await runJob(app)
      const entries = await app.rows("transactions")
      const assumed = entries.filter((entry) => entry.assumed)
      const typed = entries.filter((entry) => !entry.assumed)
      const expected = paidByTime(start, await loanIn(app), typed)
      expect(inOrder(assumed), "what each payment takes").toEqual(inOrder(expected))
      // A payment that found nothing takes something once a later transfer lets the loan grow. The job
      // goes back for it, and what is said before the job has run does not (see `nights.ts`).
      const goesBack = expected.some(({ date }, at) => date < (expected[at - 1]?.date ?? date))
      const due = dueIn(start).filter(({ isLeft }) => !isLeft)
      if (expected.length < due.length) seen.add("one left out")
      const isPart = ({ itemId, amount }: Entry) =>
        due.some((one) => one.id === itemId && amount < one.amount)
      if (expected.some(isPart)) seen.add("a part of it")
      if (new Set(due.map((one) => one.due)).size < due.length) seen.add("two on one day")
      if (typed.length > 0 && assumed.length > 1) seen.add("among others")

      const now = await app.snapshot()
      const plain = paidToday(start, await loanIn(app), entries)
      const leaves = plannedUntil(now, today).map(({ item, due, amount }) => {
        return { id: item.id, due, amount }
      })
      const byItem = (all: typeof plain.paid) =>
        all.toSorted((a, b) => (`${a.id} ${a.due}` < `${b.id} ${b.due}` ? -1 : 1))
      expect(byItem(leaves), "what leaves today").toEqual(byItem(plain.paid))
      // Plan shows a loan while something is owed on it now, whatever is still to come of today.
      const [owing, before] = [now, early].map((one) => debtOf(one).loans[0]?.state)
      if (owing) expect(owing.owed, "owed after today").toBe(plain.left)
      if (owing && before && !goesBack) expect(before, "Plan, before the job").toEqual(owing)
      if (plain.paid.length > 1) seen.add("two leave today")
      if (dueIn(start).some(({ waits }) => waits)) seen.add("one waits")

      const once = await loanIn(app)
      await runJob(app)
      expect(await loanIn(app), "once the job has run again").toEqual(once)
      if (!goesBack) expect(safeToSpend(await app.snapshot()).raw, "safe to spend").toBe(safe.raw)

      // The same, had somebody looked at the bank before the job ran.
      const other = await openMoney(start)
      other.clock.today = today
      const held = early.accounts.find(({ account: { id } }) => id === bank)
      const fromBank = (all: readonly Entry[]) =>
        all.reduce((sum, { accountId, amount }) => sum + (accountId === bank ? amount : 0), 0)
      const figure = (held?.balance ?? Number.NaN) - fromBank(assumed)
      await other.checkBalance(checkFor(early, { accountId: bank, amount: figure }))
      expect(inOrder(await other.rows("transactions")), "a check instead").toEqual(inOrder(entries))
      expect((await loanIn(other)).balance).toBe(once.balance)
    }),
    { numRuns: runs },
  )
  expect([...seen].toSorted()).toEqual([
    "a part of it",
    "among others",
    "one left out",
    "one waits",
    "two leave today",
    "two on one day",
  ])
})
