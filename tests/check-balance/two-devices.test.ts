import * as fc from "fast-check"
import { expect, it } from "vitest"
import { billsOn } from "../../src/modules/entry/domain/bill-offers"
import type { SeenEntry } from "../../src/modules/money/domain"
import {
  debtOf,
  isLoanPayment,
  type MoneySnapshot,
  openOccurrences,
  safeToSpend,
} from "../../src/modules/timeline/domain"
import { addDays, addMonths, type DateKey } from "../../src/shared/date"
import { AppError } from "../../src/shared/errors"
import { runJob } from "../card-bills/play"
import { cardInUse, cardSinceCheck } from "../fixtures/card-in-use"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  entryRow,
  goalRow,
  idOf,
  itemRow,
  personRow,
  settlementRow,
  startCategories,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { type MoneyApp, openMoney } from "../memory/money-app"
import { cases, time } from "../properties/check-rows"
import {
  bank,
  card,
  earlier,
  type Form,
  intents,
  loan,
  pairs,
  readyFor,
  savings,
  type View,
} from "./forms"

/*
 * A form that was opened before another device stored something, and is sent after that. Either the
 * app refuses it, or it does what the same form would have done that knew of it: with no question
 * that nobody was asked, and with every figure the same. Of what is done already, nothing is done.
 */

const today: DateKey = "2026-12-25"
const drawn = fc.record({
  // The first is paid off since, and its loan is closed or shown as cleared.
  owed: fc.constantFrom(100_00, 100_00, 500_00, 2_000_00, 12_000_00),
  isClosed: fc.boolean(),
  billed: fc.constantFrom(0, 1_500_00),
  inUse: fc.boolean(),
  open: fc.constantFrom(-400_00, 0, 2_000_00),
  rentDay: fc.constantFrom(-2, 0, 0, 1, 5),
  loanDay: fc.constantFrom(20, 25, 26, 28),
  before: earlier,
  both: pairs,
  wait: fc.constantFrom(0, 0, 0, 1),
})
type Drawn = typeof drawn extends fc.Arbitrary<infer T> ? T : never

const early = { date: "2026-12-20", checkedAt: Date.parse("2026-12-20T06:00:00Z") } as const

function open({ owed, billed, inUse, open, rentDay, loanDay }: Drawn) {
  const ofCard = (inUse ? cardInUse : cardSinceCheck)(billed)
  const due = addMonths("2026-12-01", 0, loanDay)
  return openMoney({
    accountTypes: startTypes,
    categories: startCategories,
    accounts: [
      accountRow("Main bank"),
      accountRow("Savings", { position: 1, typeId: typeOf("Savings").id }),
      cardRow("Everyday card", { position: 2, statementDay: 10, dueDay: 28, paidFromId: bank }),
      ...["Bike loan", "Car loan"].map((name, index) =>
        accountRow(name, { position: 3 + index, typeId: typeOf("Loan").id }),
      ),
      personRow("Ravi"),
    ],
    balanceChecks: [
      checkRow("Main bank", 60_000_00, early),
      checkRow("Savings", 30_000_00, early),
      ...ofCard.balanceChecks,
      checkRow("Bike loan", -owed, early),
      checkRow("Car loan", -4_000_00, early),
      checkRow("Ravi", open, early),
    ],
    transactions: [
      ...ofCard.transactions,
      ...["Lunch", "Fruit"].map((name, index) =>
        entryRow(name, {
          ...{ accountId: index === 0 ? bank : card, amount: 400_00, categoryId: food },
          ...{ date: "2026-12-23", enteredAt: Date.parse("2026-12-23T06:00:00Z") + index },
        }),
      ),
      entryRow("To the bike", {
        ...{ kind: "move", accountId: bank, toAccountId: loan, amount: 100_00 },
        ...{ date: "2026-12-22", enteredAt: Date.parse("2026-12-22T06:00:00Z") },
      }),
    ],
    goals: [goalRow("Trip", { opening: 4_000_00 })],
    items: [
      itemRow("Salary", {
        ...{ entryKind: "in", label: "income", amount: 40_000_00, isMainIncome: true },
        ...{ startsOn: "2027-01-01", categoryId: categoryOf("Salary").id },
      }),
      itemRow("Rent", {
        ...{ amount: 9_000_00, startsOn: addDays(today, rentDay) },
        categoryId: categoryOf("Bills").id,
      }),
      itemRow("To savings", {
        ...{ entryKind: "move", label: "move", toAccountId: savings, amount: 1_000_00 },
        startsOn: "2026-12-26",
      }),
      itemRow("To the card", {
        ...{ entryKind: "move", label: "move", toAccountId: card, amount: 500_00 },
        startsOn: "2026-12-27",
      }),
      ...["Bike loan", "Car loan"].map((name, index) =>
        itemRow(name, {
          ...{ entryKind: "move", label: "loan", toAccountId: idOf(name), seriesId: idOf(name) },
          ...{ startsOn: due, rule: { repeats: "month", every: 1, day: loanDay } },
          ...{ rateBps: index === 0 ? 1_200 : 900, amount: 500_00 },
        }),
      ),
    ],
    settlements: ["Bike loan", "Car loan"]
      .filter(() => due < today)
      .map((name) => settlementRow(name, due, { result: "skipped" })),
  })
}
const food = categoryOf("Food").id

/** What the app takes as paid has an id of its own in each app. */
const wordsOf = ({ date, note, amount, accountId, toAccountId }: SeenEntry) =>
  [date, note, amount, accountId, toAccountId].join()

const viewOf = async (app: MoneyApp): Promise<View> => ({
  home: await app.home(),
  lists: await app.lists(),
  entries: (await app.rows("transactions"))
    .filter(({ date }) => date >= "2026-12-20")
    .toSorted((one, two) => wordsOf(one).localeCompare(wordsOf(two))),
  clock: app.clock.now,
})

/** Everything that a screen says, without the ids that each app gave of its own. */
async function shownBy(app: MoneyApp) {
  const { home, lists } = await viewOf(app)
  const { snapshot } = home
  const datesIn = ({ items, today }: MoneySnapshot) =>
    items.flatMap((state) =>
      openOccurrences(state, today, addDays(today, 70)).map(({ due, reopened }) => {
        const { item } = state
        // A transfer can be called after an account that has another name since.
        const of = item.entryKind === "move" ? isLoanPayment(item) : item.name
        return [of, due, item.amount, item.accountId, item.toAccountId, reopened].join()
      }),
    )
  return {
    accounts: lists.accounts.map(({ name, balance, closed, payment }) => ({
      ...{ name, balance, closed, stopped: payment?.stopped },
    })),
    people: lists.people.map(({ name, balance }) => ({ name, balance })),
    goals: lists.goals.map(({ name, holds, short, ended, target }) => ({
      ...{ name, holds, short, ended, target },
    })),
    dates: datesIn(snapshot).toSorted(),
    bills: billsOn(snapshot, card).map(({ statementDate, left, taken }) => ({
      ...{ statementDate, left, taken },
    })),
    owed: debtOf(snapshot).left,
    safe: safeToSpend(snapshot).raw,
  }
}

const refusedWith = async (run: () => Promise<unknown>): Promise<string | null> => {
  try {
    await run()
    return null
  } catch (error) {
    if (error instanceof AppError) return error.message
    throw error
  }
}

const forms = Object.keys(intents) as Form[]

it("refuses what a form could not know, or does what one that knew it would", time, async () => {
  const seen = new Map<string, number>()
  const count = (what: string) => seen.set(what, (seen.get(what) ?? 0) + 1)
  await fc.assert(
    fc.property(drawn, async (draw) => {
      const { other, one } = draw.both
      const apps = [await open(draw), await open(draw)] as const
      const [here, alone] = apps
      let moment = Date.parse(`${today}T06:30:00Z`)
      const each = async (does: (app: MoneyApp) => Promise<unknown>) => {
        moment += 60_000
        for (const app of apps) {
          app.clock.now = moment
          await does(app)
        }
      }
      const at = (day: DateKey) =>
        each(async (app) => {
          app.clock.today = day
          await runJob(app)
        })
      await at(today)
      if (draw.isClosed)
        await each(async (app) => {
          const { id, version } = await app.account("Bike loan")
          await refusedWith(() => app.closeAccount({ id, version, insteadId: null }))
        })
      for (const first of draw.before)
        await each(async (app) => {
          const view = await viewOf(app)
          await refusedWith(async () => readyFor(first, view, view)?.send(app))
        })
      const day = addDays(today, draw.wait)
      moment += draw.wait * 86_400_000
      await at(day)

      const [opened, openedAlone] = [await viewOf(here), await viewOf(alone)]
      const stale = readyFor(one, opened, opened)
      if (stale === null) return
      const became: (string | null)[] = []
      await each(async (app) => {
        const view = await viewOf(app)
        const ready = readyFor(other, view, view)
        became.push(
          ready && (await refusedWith(() => ready.send(app)).then((no) => no ?? "stored")),
        )
      })
      if (became[0] !== "stored") return
      moment += 60_000
      here.clock.now = alone.clock.now = moment

      const { form } = one
      const refusal = await refusedWith(() => stale.send(here))
      if (refusal !== null) {
        count(`${form}: refused`)
        return
      }
      count(`${form}: stored`)
      const what = `${form} after ${other.form}`
      const fresh = readyFor(one, await viewOf(alone), openedAlone, stale.said)
      // Where there is nothing left to do, the old form has to have done nothing either.
      const unasked = fresh?.asked.filter((question) => !stale.asked.includes(question))
      expect(unasked ?? [], `${what}: nobody was asked`).toEqual([])
      expect(await refusedWith(async () => fresh?.send(alone)), what).toBeNull()
      expect(await shownBy(here), what).toEqual(await shownBy(alone))
    }),
    { numRuns: Math.ceil(cases / 6) },
  )
  // Some need a loan that is closed or paid off first.
  const rare = cases < 20_000 ? [] : forms.filter((form) => !seen.has(`${form}: stored`))
  expect(rare, JSON.stringify(Object.fromEntries(seen))).toEqual([])
})
