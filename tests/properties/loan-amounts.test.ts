import * as fc from "fast-check"
import { expect, it } from "vitest"
import {
  askedOf,
  type Draft,
  type DraftAction,
  draftToPayLoan,
  draftToSettle,
  missing,
  reduceDraft,
  sendingOf,
  toEntry,
  withDebt,
} from "../../src/modules/entry/domain"
import { AppError } from "../../src/shared/errors"
import { addDays, type DateKey } from "../../src/shared/date"
import type { Paise } from "../../src/shared/money"
import {
  accountRow,
  checkRow,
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
 * there. The loan costs nothing here, so what is owed is a plain sum. What is planned besides, and is
 * said to be another payment than that of its day, stands for that much in place of the payment.
 *
 * Something else is stored between the drawing of the screen and the tap on Save. What is saved then is
 * the amount of that moment, or nothing.
 */

const [bank, loan, payment, extra] = [
  ...["Main bank", "Bike loan", "Bike loan payment", "Something extra"],
].map(idOf) as [string, string, string, string]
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
  ahead: fc.integer({ min: 1, max: 20 }),
  before: fc.array(fc.tuple(step, fc.nat(20)), { maxLength: 4 }),
  since: fc.array(fc.tuple(step, fc.nat(20)), { maxLength: 2 }),
  opens: fc.constantFrom("pay" as const, "date" as const, "extra" as const),
  more: rupees(500, 6_000),
  back: fc.nat(12),
  answers: fc.array(fc.boolean(), { minLength: 3, maxLength: 3 }),
  way: fc.constantFrom(...(["straight", "payer", "somebody else", "swap", "kind"] as const)),
})

async function world(owed: Paise, monthly: Paise, more: Paise | null, today: DateKey) {
  const app = await openMoney({
    accountTypes: startTypes,
    accounts: [
      accountRow("Main bank"),
      accountRow("Bike loan", { typeId: typeOf("Loan").id, position: 1 }),
      personRow("Ravi"),
    ],
    balanceChecks: [
      checkRow("Main bank", 90_000_00),
      checkRow("Bike loan", -owed),
      checkRow("Ravi", 0),
    ],
    items: [
      itemRow("Bike loan payment", {
        ...{ entryKind: "move", label: "loan", accountId: bank, toAccountId: loan, seriesId: loan },
        ...{ rateBps: 0, amount: monthly, startsOn: due },
        rule: { repeats: "month", every: 1, day: 5 },
      }),
      ...(more === null
        ? []
        : [
            itemRow("Something extra", {
              ...{ entryKind: "move", label: "move", accountId: bank, toAccountId: loan },
              ...{ seriesId: extra, amount: more, startsOn: due, rule: { repeats: "once" } },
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

const rowsOf = async (app: MoneyApp): Promise<Row[]> => await app.rows("transactions")
let made = 0

/** What another device does. What cannot be done is not. */
async function act(app: MoneyApp, does: { does: string; amount?: Paise }, ago: number) {
  const { today } = app.clock
  const day = addDays(today, -ago)
  const date = day > checked ? day : addDays(checked, 1)
  try {
    if (does.does === "job") await app.assumeBills()
    else if (does.does === "skips" || does.does === "settles") {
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
  const seen = { saved: 0, refused: 0, instead: 0, capped: 0, cleared: 0, extra: 0 }
  await fc.assert(
    fc.property(household, async (drawn) => {
      const { owed, monthly, ahead, before, since, opens, back, answers, way, more } = drawn
      const today = addDays("2026-12-26", ahead)
      const isExtra = opens === "extra" && due <= today
      const app = await world(owed, monthly, isExtra ? more : null, today)
      for (const [one, ago] of before) await act(app, one, ago)

      const figures = async () => ({ lists: await app.lists(), snapshot: await app.snapshot() })
      const start = await figures()
      const opensFor = isExtra ? extra : payment
      const item = start.snapshot.items.find((one) => one.item.id === opensFor)?.item
      if (item === undefined) throw new Error("no payment")
      const about = { id: idOf("own"), today }
      const isDated = opens === "date" && due <= today
      const settled = draftToSettle(item, { id: about.id, due, date: today, amount: item.amount })
      const opened = isExtra
        ? { ...settled, notFor: [extra] }
        : isDated
          ? settled
          : draftToPayLoan(await app.account("Bike loan"), bank, about)
      const day = addDays(today, -back)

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
        return { draft, isReady, rows, instead, sent: isReady && sendingOf(draft, lists, snapshot) }
      }
      const send = async (sent: ReturnType<typeof sendingOf>) => {
        if (sent.as === "settle") await app.settle(sent.input)
        else if (sent.as === "entry") await app.saveEntry(sent.input)
        else throw new Error(sent.as)
      }
      // A date that nobody answered takes no more than was missing since its day. Said to be another
      // one or paid by somebody else, it is a payment like that of Pay.
      const whole = (rows: readonly Row[], { notFor }: Draft) => {
        if (isExtra) return more
        return isDated && due < today && way !== "somebody else" && !notFor.includes(payment)
          ? Math.min(monthly, takes(owed, rows, due))
          : monthly
      }
      const is = (
        {
          rows,
          instead,
          draft,
        }: Pick<Awaited<ReturnType<typeof look>>, "rows" | "draft"> & {
          instead?: Row | undefined
        },
        on: DateKey,
      ) => Math.min(instead?.amount ?? whole(rows, draft), takes(owed, rows, on))

      // Somebody else pays it, or it goes somewhere else, and all is as it was then.
      const steps = [...ways[way], { do: "date", date: day > checked ? day : today }] as const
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
      if (first.instead) seen.instead++

      for (const [one, ago] of since) await act(app, one, ago)
      const then = await rowsOf(app)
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
        const own = all.find(({ id }) => id === about.id)
        const rows = all.filter(({ id }) => id !== about.id)
        // The one that gave way to it.
        const instead = then.find(({ id }) => rows.every((row) => row.id !== id))
        expect(own?.amount).toBe(is({ rows, instead, draft: first.draft }, date))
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
      const all = await rowsOf(app)
      expect(all.find(({ id }) => id === about.id)?.amount).toBe(toEntry(now.draft).amount)
    }),
    { numRuns: cases / 2 },
  )
  expect(Math.min(...Object.values(seen))).toBeGreaterThan(cases / 100)
})
