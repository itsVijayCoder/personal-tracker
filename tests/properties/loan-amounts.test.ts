import * as fc from "fast-check"
import { expect, it } from "vitest"
import {
  askedOf,
  type Draft,
  type DraftAction,
  draftForPlan,
  draftToPayLoan,
  draftToSettle,
  missing,
  reduceDraft,
  sendingOf,
  toEntry,
  withDebt,
} from "../../src/modules/entry/domain"
import type { ItemInput, StoredItem } from "../../src/modules/timeline/domain"
import { AppError } from "../../src/shared/errors"
import { addDays, type DateKey } from "../../src/shared/date"
import type { Paise } from "../../src/shared/money"
import {
  accountRow,
  checkRow,
  formOf,
  idOf,
  itemRow,
  personRow,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { settingsRow } from "../fixtures/settings"
import { type MoneyApp, openMoney } from "../memory/money-app"
import { cases, time } from "./check-rows"

/*
 * An amount that the app fills in for a loan, worked out once more from the rule: the least of the
 * payment and of what was owed at the end of the day of the entry, and of each day since. Where the
 * entry takes the place of a payment that the app took as made, that one is the payment, and is not
 * there. A date of which somebody said that it has not happened leaves today, so it takes what is owed
 * today, or nothing once the loan was cleared since. The loan costs nothing here, so what is owed is a plain sum. What is planned besides, and is
 * said to be another payment than that of its day, stands for that much in place of the payment, and for
 * nothing once it goes to another account. For a day to come it is planned, by the same rule.
 *
 * Something else is stored between the drawing of the screen and the tap on Save. What is saved then is
 * the amount of that moment, or nothing.
 */

const [bank, savings, ravi, loan, payment, extra] = [
  ...["Main bank", "Savings", "Ravi", "Bike loan", "Bike loan payment", "Something extra"],
].map(idOf) as [string, string, string, string, string, string]
const checked: DateKey = "2026-12-20"
const due: DateKey = "2027-01-05"
const old = /^Something else is open by now/

interface Row {
  id: string
  accountId: string
  toAccountId: string | null
  amount: Paise
  date: DateKey
  assumed: boolean
}

/** The most that a loan can take on a day. */
function takes(owed: Paise, rows: readonly Row[], day: DateKey): Paise {
  const owedOn = (until: DateKey) =>
    rows
      .filter(({ date }) => date <= until)
      .reduce((sum, { accountId, amount }) => sum + (accountId === loan ? amount : -amount), owed)
  const days = [day, ...rows.map(({ date }) => date).filter((date) => date > day)]
  return Math.max(0, Math.min(...days.map(owedOn)))
}

const rupees = (min: number, max: number) => fc.integer({ min, max }).map((one) => one * 100)
const step = fc.oneof(
  fc.record({
    does: fc.constantFrom("pays" as const, "borrows" as const),
    amount: rupees(1, 9_000),
  }),
  fc.record({
    does: fc.constantFrom(...(["deletes", "undoes", "job", "skips", "settles"] as const)),
  }),
)
const household = fc.record({
  owed: rupees(0, 12_000),
  monthly: rupees(500, 6_000),
  /** Often the very day, as what is planned once can be changed no more after it. */
  ahead: fc.oneof(fc.constant(10), { weight: 3, arbitrary: fc.integer({ min: 1, max: 20 }) }),
  before: fc.array(fc.tuple(step, fc.nat(20)), { maxLength: 4 }),
  /** The job runs at the end of that, as it does each night. */
  hasRun: fc.boolean(),
  since: fc.array(fc.tuple(step, fc.nat(20)), { maxLength: 2 }),
  opens: fc.constantFrom(...(["pay", "date", "extra", "extra", "plan"] as const)),
  more: rupees(500, 6_000),
  back: fc.nat(12),
  isAhead: fc.constantFrom(false, false, false, false, true),
  /**
   * Another device sends what is planned besides elsewhere, before or after what else it does. What Ravi
   * is to pay back into the loan comes from the bank by now, or repeats.
   */
  moves: fc.constantFrom(null, "first" as const, "last" as const),
  answers: fc.array(fc.boolean(), { minLength: 3, maxLength: 3 }),
  becomes: fc.constantFrom<Partial<ItemInput>>(
    { accountId: bank },
    { rule: { repeats: "week", every: 1 } },
    { accountId: bank, rule: { repeats: "month", every: 1, day: 28 } },
  ),
  way: fc.constantFrom(...(["straight", "payer", "somebody else", "swap", "kind"] as const)),
})

async function world(
  { owed, monthly }: Record<"owed" | "monthly", Paise>,
  besides: Partial<StoredItem> | null,
  today: DateKey,
) {
  const app = await openMoney({
    accountTypes: startTypes,
    accounts: [
      accountRow("Main bank"),
      accountRow("Bike loan", { typeId: typeOf("Loan").id, position: 1 }),
      accountRow("Savings", { typeId: typeOf("Savings").id, position: 2 }),
      personRow("Ravi"),
    ],
    balanceChecks: [
      checkRow("Main bank", 90_000_00),
      checkRow("Bike loan", -owed),
      checkRow("Savings", 0),
      checkRow("Ravi", 6_000_00),
    ],
    items: [
      itemRow("Bike loan payment", {
        ...{ entryKind: "move", label: "loan", accountId: bank, toAccountId: loan, seriesId: loan },
        ...{ rateBps: 0, amount: monthly, startsOn: due },
        rule: { repeats: "month", every: 1, day: 5 },
      }),
      ...(besides === null
        ? []
        : [
            itemRow("Something extra", {
              ...{ entryKind: "move", label: "move", accountId: bank, toAccountId: loan },
              ...{ seriesId: extra, startsOn: due, rule: { repeats: "once" }, ...besides },
            }),
          ]),
    ],
    settings: [settingsRow({ payAccountId: bank, incomeAccountId: bank })],
  })
  app.clock.today = today
  return app
}

/** What somebody does on the form and takes back. */
const ways = {
  straight: [],
  payer: [
    { do: "account", accountId: idOf("Ravi") },
    { do: "account", accountId: bank },
  ],
  "somebody else": [{ do: "account", accountId: idOf("Ravi") }],
  swap: [{ do: "swap" }, { do: "swap" }],
  kind: [
    { do: "mode", mode: "in" },
    { do: "mode", mode: "move" },
    { do: "account", accountId: bank },
    { do: "to", accountId: loan },
  ],
} satisfies Record<string, readonly DraftAction[]>

/** Whether somebody said of the date that it has not happened yet. */
const waitsIn = async (app: MoneyApp) =>
  (await app.rows("settlements")).some(
    ({ itemId, date, result }) => itemId === payment && date === due && result === "reopened",
  )
const rowsOf = async (app: MoneyApp): Promise<Row[]> => await app.rows("transactions")
let made = 0

/** What another device does. What cannot be done is not. */
async function act(
  app: MoneyApp,
  does: { does: string; amount?: Paise; change?: Partial<ItemInput> },
  ago = 0,
) {
  const { today } = app.clock
  const day = addDays(today, -ago)
  const date = day > checked ? day : addDays(checked, 1)
  try {
    if (does.does === "job") await app.assumeBills()
    else if (does.does === "moves") {
      const row = (await app.rows("items")).find(({ id }) => id === extra)
      if (row) await app.saveItem({ ...formOf(row, today), ...does.change })
    } else if (does.does === "skips" || does.does === "settles") {
      // The first of what is planned that is still open.
      const result = does.does === "skips" ? "skipped" : "paid"
      await app.settle({ itemId: ago % 2 === 0 ? payment : extra, date: due, result })
    } else if (does.does === "deletes" || does.does === "undoes") {
      const row = (await rowsOf(app)).find(({ assumed }) => !assumed)
      if (row === undefined) return
      const gone = await app.removeEntry({ id: row.id, version: 1, bill: "reopened" })
      if (does.does === "undoes") await app.undo(gone)
    } else {
      const [accountId, toAccountId] = does.does === "pays" ? [bank, loan] : [loan, bank]
      await app.saveEntry({
        ...{ id: idOf(`made ${++made}`), version: 0, kind: "move", accountId, toAccountId, date },
        ...{ amount: does.amount ?? 0, note: "", categoryId: null, notFor: [payment, extra] },
        ...{ beforeCheck: false, toBeforeCheck: false },
      })
    }
  } catch (error) {
    if (!(error instanceof AppError)) throw error
  }
}

it("fills in for a loan what the plain rule says, and saves nothing else", time, async () => {
  const seen = {
    ...{ saved: 0, refused: 0, instead: 0, capped: 0, cleared: 0, extra: 0 },
    ...{ planned: 0, moved: 0, plan: 0, changed: 0 },
  }
  await fc.assert(
    fc.property(household, async (drawn) => {
      const { owed, monthly, ahead, before, since, opens, back, answers, way, more } = drawn
      const { moves, hasRun, becomes } = drawn
      // A plan that is moved ahead is one more plan, which is a rule of its own.
      const isAhead = drawn.isAhead && opens !== "plan"
      const today = addDays("2026-12-26", ahead)
      const isExtra = opens === "extra" && due <= today
      const isPlan = opens === "plan"
      const besides = isPlan
        ? { accountId: ravi, amount: more, since: 1 }
        : isExtra
          ? { amount: more }
          : null
      const app = await world({ owed, monthly }, besides, today)
      for (const [one, ago] of before) await act(app, one, ago)
      if (hasRun) await act(app, { does: "job" })

      const figures = async () => ({ lists: await app.lists(), snapshot: await app.snapshot() })
      const start = await figures()
      const opensFor = besides ? extra : payment
      const item = start.snapshot.items.find((one) => one.item.id === opensFor)?.item
      if (item === undefined) throw new Error("no payment")
      const about = { id: idOf("own"), today }
      const isDated = opens === "date" && due <= today
      const settled = draftToSettle(
        item,
        { id: about.id, due, date: today, amount: item.amount },
        start.snapshot,
      )
      const opened = isPlan
        ? draftForPlan(item, about)
        : isExtra
          ? { ...settled, notFor: [extra] }
          : isDated
            ? settled
            : draftToPayLoan(await app.account("Bike loan"), bank, about)
      const day = addDays(today, isAhead ? 1 + back : -back)

      /** The screen once somebody has said what they were asked. Null when there is nothing to save. */
      const look = async (from: Draft) => {
        const now = await figures()
        const { lists, snapshot } = now
        let draft = withDebt(from, now)
        for (const is of answers) {
          const { offers, isAsking } = askedOf(draft, snapshot)
          const match = offers.find(({ answer }) => answer === null)?.match
          if (!isAsking || match === undefined) break
          draft = withDebt(reduceDraft(draft, { do: "pays", match, is }, lists), now)
        }
        const { isAsking, answered, match } = askedOf(draft, snapshot)
        const rows = (await rowsOf(app)).filter(({ id }) => id !== match?.replaces[0]?.id)
        const [instead] = match?.replaces ?? []
        const isReady = missing(draft, lists, today) === null && !isAsking && answered === null
        const waits = await waitsIn(app)
        return {
          draft,
          isReady,
          waits,
          rows,
          instead,
          sent: isReady && sendingOf(draft, lists, snapshot),
        }
      }
      const send = async (sent: ReturnType<typeof sendingOf>) => {
        if (sent.as === "settle") await app.settle(sent.input)
        else if (sent.as === "entry") await app.saveEntry(sent.input)
        else if (sent.as === "plan") await app.saveItem(sent.input)
        else throw new Error(sent.as)
      }
      /** What the form made, an entry or a plan. */
      const ownOf = async () =>
        [...(await rowsOf(app)), ...(await app.rows("items"))].find(({ id }) => id === about.id)
      let isMoved = false
      // A date that nobody answered takes no more than was missing since its day. Said to be another
      // one or paid by somebody else, it is a payment like that of Pay.
      const whole = ({ rows, waits, draft: { notFor } }: Moment) => {
        if (besides) return isMoved ? 0 : more
        const isOfDate = isDated && !isAhead && due < today && way !== "somebody else"
        if (!isOfDate || notFor.includes(payment)) return monthly
        const missed = takes(owed, rows, due)
        return waits && missed > 0 ? monthly : Math.min(monthly, missed)
      }
      type Moment = Pick<Awaited<ReturnType<typeof look>>, "rows" | "draft" | "waits"> & {
        instead?: Row | undefined
      }
      const is = (moment: Moment, on: DateKey) =>
        Math.min(moment.instead?.amount ?? whole(moment), takes(owed, moment.rows, on))

      // Somebody else pays it, or it goes somewhere else, and all is as it was then.
      const steps = [
        ...(isPlan ? [] : ways[way]),
        { do: "date", date: day > checked ? day : today },
      ] as const
      const first = await look(
        steps.reduce<Draft>(
          (draft, step) => reduceDraft(withDebt(draft, start), step, start.lists),
          opened,
        ),
      )
      const { date } = first.draft
      if (!first.isReady || first.sent === false) {
        seen.cleared++
        return
      }
      expect(toEntry(first.draft).amount).toBe(is(first, date))
      if (toEntry(first.draft).amount < monthly) seen.capped++
      if (isExtra) seen.extra++
      if (isPlan) seen.plan++
      if (first.instead) seen.instead++

      const change = isPlan ? becomes : { toAccountId: savings }
      if (moves === "first") await act(app, { does: "moves", change })
      for (const [one, ago] of since) await act(app, one, ago)
      if (moves === "last") await act(app, { does: "moves", change })
      isMoved = (await app.rows("items")).some(
        ({ id, since, toAccountId }) =>
          id === extra && (isPlan ? since === null : toAccountId === savings),
      )
      if (isMoved) seen[isPlan ? "changed" : "moved"]++
      const [then, waits] = [await rowsOf(app), await waitsIn(app)]
      const why = await send(first.sent).then(
        () => null,
        (error: unknown) => {
          if (error instanceof AppError) return error.message
          throw error
        },
      )
      if (why === null) {
        seen.saved++
        // What was saved is what the rule says of the moment just before.
        const all = await rowsOf(app)
        const own = await ownOf()
        if (isAhead) seen.planned++
        const rows = all.filter(({ id }) => id !== about.id)
        // The one that gave way to it.
        const instead = then.find(({ id }) => rows.every((row) => row.id !== id))
        expect(own?.amount).toBe(is({ rows, instead, waits, draft: first.draft }, date))
        return
      }
      seen.refused++
      expect(await rowsOf(app)).toHaveLength(then.length)
      // The screen reads the figures again, and what it shows then is taken.
      const now = await look(first.draft)
      if (now.sent === false) return
      // Where the app took the payment as made since, the same figure can be right for another reason.
      if (old.test(why) && !now.instead && now.sent.as === first.sent.as)
        expect(toEntry(now.draft).amount).not.toBe(toEntry(first.draft).amount)
      expect(toEntry(now.draft).amount).toBe(is(now, date))
      await send(now.sent)
      expect((await ownOf())?.amount).toBe(toEntry(now.draft).amount)
    }),
    { numRuns: cases / 2 },
  )
  expect(Math.min(...Object.values(seen))).toBeGreaterThan(cases / 100)
})
