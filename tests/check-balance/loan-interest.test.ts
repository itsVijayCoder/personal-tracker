import * as fc from "fast-check"
import { expect, it } from "vitest"
import type { Entry } from "../../src/modules/money/domain"
import { balanceFrom } from "../../src/modules/money/domain/balance"
import { safeToSpend } from "../../src/modules/timeline/domain"
import { addDays, addMonths, type DateKey } from "../../src/shared/date"
import { runJob } from "../card-bills/play"
import {
  accountRow,
  checkRow,
  entryRow,
  idOf,
  itemRow,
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
const back = fc.integer({ min: 0, max: looked - 1 })

const drawn = fc.record({
  owed: rupees,
  rateBps: fc.constantFrom(900, 1_200, 2_400, 3_600),
  monthly: fc.record({ amount: rupees, ago: back }),
  /** Once each, from an account to the loan. */
  plans: fc.array(fc.record({ amount: rupees, ago: back, from: fc.constantFrom(bank, savings) }), {
    maxLength: 4,
  }),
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
          ...{ rule: { repeats: "once" }, startsOn: addDays(today, -ago) },
        }),
      ),
    ],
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

/** Everything that was due before today, in the order in which time pays it. */
function dueIn({ items = [] }: Start) {
  return items
    .flatMap(({ rule, startsOn, ...item }) => {
      const months = rule.repeats === "month" ? [0, 1, 2] : [0]
      return months.map((month) => ({ ...item, due: addMonths(startsOn, month) }))
    })
    .filter(({ due }) => due < today)
    .map((one) => ({ ...one, turn: `${one.due} ${one.accountId === bank ? 0 : 1} ${one.id}` }))
    .toSorted((a, b) => (a.turn < b.turn ? -1 : 1))
}

/**
 * What time makes of all that was due: one after the other, each takes the most that leaves the loan
 * at nothing or below on its day and at the end of every day since. One that finds nothing is left
 * out. What somebody typed may be more than was owed, and nothing is added to that.
 */
function paidByTime(
  start: Start,
  { account, check }: Awaited<ReturnType<typeof loanIn>>,
  typed: readonly Entry[],
): Entry[] {
  const all = [...typed]
  for (const { id, accountId, amount: planned, due } of dueIn(start)) {
    const made = (amount: number) => ({
      ...entryRow(`${due} ${id}`, { kind: "move", accountId, toAccountId: loan, date: due }),
      ...{ itemId: id, assumed: true, amount },
    })
    const isTooMuch = (amount: number) => {
      const holds = balanceFrom(account, check, [...all, made(amount)])
      for (let day = due; day <= today; day = addDays(day, 1)) if (holds(day) > 0) return true
      return false
    }
    let [most, tooMuch] = [0, planned + 1]
    while (tooMuch - most > 1) {
      const half = Math.floor((most + tooMuch) / 2)
      if (isTooMuch(half)) tooMuch = half
      else most = half
    }
    if (most > 0) all.push(made(most))
  }
  return all.slice(typed.length)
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
      const due = dueIn(start)
      if (expected.length < due.length) seen.add("one left out")
      const isPart = ({ itemId, amount }: Entry) =>
        due.some((one) => one.id === itemId && amount < one.amount)
      if (expected.some(isPart)) seen.add("a part of it")
      if (new Set(due.map((one) => one.due)).size < due.length) seen.add("two on one day")
      if (typed.length > 0 && assumed.length > 1) seen.add("among others")
      const once = await loanIn(app)
      await runJob(app)
      expect(await loanIn(app), "once the job has run again").toEqual(once)
      expect(safeToSpend(await app.snapshot()).raw, "safe to spend").toBe(safe.raw)

      // The same, had somebody looked at the bank before the job ran.
      const other = await openMoney(start)
      other.clock.today = today
      const held = early.accounts.find(({ account: { id } }) => id === bank)
      const leaves = (all: readonly Entry[]) =>
        all.reduce((sum, { accountId, amount }) => sum + (accountId === bank ? amount : 0), 0)
      const figure = (held?.balance ?? Number.NaN) - leaves(assumed)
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
    "two on one day",
  ])
})
