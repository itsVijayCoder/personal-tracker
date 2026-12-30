import * as fc from "fast-check"
import { expect, it } from "vitest"
import { balanceOf, type Entry } from "../../src/modules/money/domain"
import { safeToSpend } from "../../src/modules/timeline/domain"
import { addDays, type DateKey } from "../../src/shared/date"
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
const inOrder = (rows: readonly Entry[]) =>
  rows
    .map(({ itemId, date, amount, assumed }) => `${date} ${String(itemId)} ${amount} ${assumed}`)
    .toSorted()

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
      const { account, check } = await loanIn(app)
      const assumed = entries.filter((entry) => entry.assumed)
      const typed = entries.filter((entry) => !entry.assumed)
      /** The least that was owed at the end of any day since one. */
      const least = (all: readonly Entry[], since: DateKey) => {
        let owed = Number.POSITIVE_INFINITY
        for (let day = since; day <= today; day = addDays(day, 1)) {
          owed = Math.min(owed, 0 - balanceOf(account, check, all, day))
        }
        return owed
      }
      for (const entry of assumed) {
        // What somebody typed may be more than was owed. Nothing is added to that.
        expect(least(entries, entry.date), "never in credit").toBeGreaterThanOrEqual(0)
        const planned = start.items?.find(({ id }) => id === entry.itemId)?.amount ?? 0
        if (entry.amount === planned) continue
        seen.add("a part of it")
        const more = entries.map((one) =>
          one.id === entry.id ? { ...one, amount: one.amount + 1 } : one,
        )
        expect(least(more, entry.date), "all that it could take").toBeLessThan(0)
      }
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
  expect([...seen].toSorted()).toEqual(["a part of it", "among others"])
})
