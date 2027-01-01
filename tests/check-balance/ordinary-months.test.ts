import * as fc from "fast-check"
import { expect, it } from "vitest"
import type { EntryInput } from "../../src/modules/money/domain"
import {
  clearedLoans,
  debtOf,
  type MoneySnapshot,
  nextToPay,
  planFor,
  safeToSpend,
} from "../../src/modules/timeline/domain"
import { addDays, addMonths, type DateKey } from "../../src/shared/date"
import { newId } from "../../src/shared/id"
import { runJob } from "../card-bills/play"
import {
  accountRow,
  cardRow,
  categoryOf,
  checkRow,
  idOf,
  itemRow,
  personRow,
  startCategories,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { settingsRow } from "../fixtures/settings"
import { checkFor, expectedOn } from "../helpers/check-balance"
import { type MoneyApp, openMoney } from "../memory/money-app"
import { cases, time } from "../properties/check-rows"
import {
  evening,
  leftOn,
  type LoanName,
  paysOn,
  type Plain,
  plainSafe,
  type PlainLoan,
  type Terms,
  toCard,
} from "./plain-months"

/*
 * Four months of an ordinary person, who uses what Plan and the card offer now and then. Every
 * morning, and after everything that they do, each account holds what plain sums say, and safe to
 * spend is what is there before payday once everything is paid.
 */

const first: DateKey = "2026-09-02"
const nights = 125
const names = ["Bike loan", "Car loan"] as const
const [bank, savings, card, ravi] = ["Main bank", "Savings", "Everyday card", "Ravi"].map(idOf) as [
  string,
  string,
  string,
  string,
]
const hundreds = (least: number, most: number) =>
  fc.integer({ min: least, max: most }).map((some) => some * 100_00)
const which = fc.constantFrom(...names)

const act = fc.oneof(
  fc.record({ does: fc.constant("move"), part: fc.constantFrom(30, 100, 100), to: which }),
  fc.record({ does: fc.constant("new loan"), part: fc.constantFrom(50, 100) }),
  fc.record({ does: fc.constant("plan"), extra: hundreds(5, 60) }),
  fc.record({ does: fc.constant("cleared"), moves: fc.boolean() }),
  fc.record({ does: fc.constant("pay loan"), to: which, part: fc.constantFrom(20, 100) }),
  fc.record({ does: fc.constant("borrow"), from: which, amount: hundreds(5, 40) }),
  fc.record({ does: fc.constant("pay bill") }),
  fc.record({ does: fc.constantFrom("look at the bank", "look at the card") }),
  fc.record({ does: fc.constantFrom("lend", "save"), amount: hundreds(1, 20) }),
  fc.record({ does: fc.constant("paid back"), part: fc.constantFrom(50, 100) }),
  fc.record({ does: fc.constant("call it even") }),
)
type Act = typeof act extends fc.Arbitrary<infer T> ? T : never
const drawn = fc.record({
  /** Statement and due day, always in this order within a month of each other. */
  card: fc.constantFrom([5, 25], [12, 1], [20, 8], [28, 17]),
  payday: fc.constantFrom(1, 7, 25, 28),
  ...{ rentDay: fc.constantFrom(3, 5, 10), phoneDay: fc.constantFrom(2, 14, 26) },
  ...{ bike: fc.oneof(hundreds(0, 300), fc.constant(0)), car: hundreds(0, 900) },
  ...{ bikePays: hundreds(10, 60), carPays: hundreds(10, 60) },
  ...{ bikeDay: fc.constantFrom(5, 15, 27), carDay: fc.constantFrom(5, 11, 22) },
  /** What is bought on the card, every few days. */
  shops: fc.array(hundreds(1, 40), { minLength: 5, maxLength: 9 }),
  every: fc.integer({ min: 2, max: 6 }),
  // Mostly once the card was in use for a while.
  acts: fc.array(
    fc.record({
      on: fc.oneof(
        { weight: 1, arbitrary: fc.nat(40) },
        { weight: 4, arbitrary: fc.integer({ min: 40, max: nights - 1 }) },
      ),
      act,
      undoes: fc.constantFrom(false, false, false, true),
    }),
    { minLength: 3, maxLength: 9 },
  ),
})
type Drawn = typeof drawn extends fc.Arbitrary<infer T> ? T : never

const termsOf = ({ card: [statementDay, dueDay], payday, rentDay, phoneDay }: Drawn): Terms => ({
  ...{ payday, rentDay, phoneDay, statementDay, dueDay },
  ...{ salary: 90_000_00, rent: 18_000_00, phone: 499_00, cushion: 10_000_00 },
})
const monthly = (day: number) => ({
  rule: { repeats: "month", every: 1, day } as const,
  startsOn: day >= 2 ? addMonths(first, 0, day) : addMonths(first, 1, day),
})

function start(draw: Drawn): { terms: Terms; plain: Plain } {
  const pays = (amount: number) => [{ from: first, amount }]
  return {
    terms: termsOf(draw),
    plain: {
      ...{ bank: 150_000_00, savings: 40_000_00, card: 0, ravi: 3_000_00, bill: null },
      loans: {
        "Bike loan": { owed: draw.bike, pays: pays(draw.bikePays), day: draw.bikeDay },
        "Car loan": { owed: draw.car, pays: pays(draw.carPays), day: draw.carDay },
      },
    },
  }
}

const open = ({ terms, plain }: ReturnType<typeof start>) =>
  openMoney({
    settings: [settingsRow({ cushion: terms.cushion })],
    accountTypes: startTypes,
    categories: startCategories,
    accounts: [
      accountRow("Main bank"),
      accountRow("Savings", { position: 1, typeId: typeOf("Savings").id }),
      cardRow("Everyday card", { ...terms, position: 2 }),
      ...names.map((name, at) => accountRow(name, { position: 3 + at, typeId: typeOf("Loan").id })),
      personRow("Ravi"),
    ],
    balanceChecks: [
      checkRow("Main bank", plain.bank, { date: first, checkedAt: 1 }),
      checkRow("Savings", plain.savings, { date: first, checkedAt: 1 }),
      checkRow("Everyday card", 0, { date: first, checkedAt: 1 }),
      checkRow("Ravi", plain.ravi, { date: first, checkedAt: 1 }),
      ...names.map((name) =>
        checkRow(name, 0 - (plain.loans[name]?.owed ?? 0), { date: first, checkedAt: 1 }),
      ),
    ],
    items: [
      itemRow("Salary", {
        ...({ entryKind: "in", label: "income", isMainIncome: true } as const),
        ...{ amount: terms.salary, ...monthly(terms.payday) },
      }),
      itemRow("Rent", { amount: terms.rent, ...monthly(terms.rentDay) }),
      itemRow("Phone", { accountId: card, amount: terms.phone, ...monthly(terms.phoneDay) }),
      ...names.map((name) => {
        const { day, pays } = plain.loans[name] ?? { day: 5, pays: [] }
        return itemRow(`Payment of ${name}`, {
          ...({ entryKind: "move", label: "loan", toAccountId: idOf(name), rateBps: 0 } as const),
          ...{ amount: pays[0]?.amount ?? 0, ...monthly(day) },
        })
      }),
    ],
  })

const typed = (app: MoneyApp, from: string, to: string | null, amount: number): EntryInput => ({
  ...{ id: newId(), version: 0, kind: to === null ? "out" : "move", note: "" },
  ...{ accountId: from, toAccountId: to, amount, date: app.clock.today },
  categoryId: to === null ? categoryOf("Food").id : null,
  ...{ beforeCheck: false, toBeforeCheck: false },
})
/** As somebody does who says that it is none of what is planned. */
async function enter(app: MoneyApp, from: string, to: string | null, amount: number) {
  const notFor = (await app.snapshot()).items.map(({ item }) => item.id)
  return app.saveEntry({ ...typed(app, from, to, amount), notFor })
}

const owes = (plain: Plain, name: LoanName, more: number): Plain => {
  const loan = plain.loans[name]
  if (loan === undefined) throw new Error(`no ${name}`)
  return { ...plain, loans: { ...plain.loans, [name]: { ...loan, owed: loan.owed + more } } }
}
const paysFrom = (loan: PlainLoan, from: DateKey, amount: number): PlainLoan => ({
  ...{ ...loan, pays: [...loan.pays, { from, amount }] },
})
const nameOf = (id: string): LoanName =>
  (["Bike loan", "Car loan", "Card balance"] as const).find((name) => idOf(name) === id) ??
  "Card balance"

/** Does one thing in the app, and says what plain sums make of it. Null where it cannot be done. */
async function doIt(
  app: MoneyApp,
  one: Act,
  { plain, terms, snapshot }: { plain: Plain; terms: Terms; snapshot: MoneySnapshot },
): Promise<{ plain: Plain; changeId: string | null } | null> {
  const { today } = app.clock
  const tomorrow = addDays(today, 1)
  switch (one.does) {
    case "move":
    case "new loan": {
      const amount = Math.floor((plain.card * one.part) / 100)
      if (amount < 100) return null
      const isNew = one.does === "new loan"
      const into: LoanName = isNew ? "Card balance" : one.to
      if (isNew && plain.loans[into] !== undefined) return null
      const type = typeOf("Loan")
      const fresh = {
        ...{ id: idOf(into), version: 0, name: into, typeId: type.id, colour: "ink" as const },
        ...{ behaviour: type.behaviour, opening: 0 },
        details: { rateBps: 0, payment: 2_500_00, paymentDay: 9, paidFromId: bank },
      }
      const { changeId } = await app.moveToLoan({
        ...{ id: newId(), cardId: card, loanId: idOf(into), amount },
        newLoan: isNew ? fresh : null,
      })
      const loan: PlainLoan = { owed: 0, pays: [{ from: tomorrow, amount: 2_500_00 }], day: 9 }
      const with1 = isNew ? { ...plain, loans: { ...plain.loans, [into]: loan } } : plain
      return { changeId, plain: owes(toCard(with1, amount), into, amount) }
    }
    case "plan": {
      const plan = planFor(debtOf(snapshot), one.extra)
      if (plan === null) return null
      const { loan, was, now, payerId, from } = plan
      // All cost the same, so of those that are paid the one with the least left comes first, as they
      // are once today is over.
      const then = evening(plain, terms, today).loans
      const open = Object.values(then).filter((one) => one.owed > 0 && paysOn(one, tomorrow) > 0)
      const name = nameOf(loan.id)
      const own = plain.loans[name]
      if (own === undefined) throw new Error("no loan")
      expect(then[name]?.owed).toBe(Math.min(...open.map(({ owed }) => owed)))
      expect(was).toBe(paysOn(own, tomorrow))
      const { changeId } = await app.saveLoanPlan({ loanId: loan.id, was, now, payerId, from })
      const loans = { ...plain.loans, [name]: paysFrom(own, tomorrow, was + one.extra) }
      return { changeId, plain: { ...plain, loans } }
    }
    case "cleared": {
      const [cleared] = clearedLoans(snapshot)
      if (cleared === undefined) return null
      const own = plain.loans[nameOf(cleared.id)]
      expect(own?.owed).toBe(0)
      if (own === undefined) return null
      const next = one.moves ? nextToPay(debtOf(snapshot)) : null
      const to =
        next?.state == null || next.payerId === null
          ? null
          : { loanId: next.id, was: next.state.payment, payerId: next.payerId }
      const { amount } = cleared
      const { changeId } = await app.endLoanPayment({ loanId: cleared.id, amount, to })
      const loans = { ...plain.loans, [nameOf(cleared.id)]: paysFrom(own, today, 0) }
      if (to === null) return { changeId, plain: { ...plain, loans } }
      const other = plain.loans[nameOf(to.loanId)]
      if (other === undefined) throw new Error("no loan")
      const more = paysFrom(other, tomorrow, paysOn(other, tomorrow) + paysOn(own, tomorrow))
      return { changeId, plain: { ...plain, loans: { ...loans, [nameOf(to.loanId)]: more } } }
    }
    case "pay loan": {
      const amount = Math.floor(((plain.loans[one.to]?.owed ?? 0) * one.part) / 100)
      if (amount < 100) return null
      const { changeId } = await enter(app, bank, idOf(one.to), amount)
      return { changeId, plain: owes({ ...plain, bank: plain.bank - amount }, one.to, -amount) }
    }
    case "borrow": {
      const { changeId } = await enter(app, idOf(one.from), bank, one.amount)
      const more = { ...plain, bank: plain.bank + one.amount }
      return { changeId, plain: owes(more, one.from, one.amount) }
    }
    case "pay bill": {
      const amount = leftOn(plain)
      if (amount === 0 || plain.bill === null) return null
      const { changeId } = await app.payBill({
        ...{ cardId: card, statementDate: plain.bill.statement },
        entry: typed(app, bank, card, amount),
      })
      return { changeId, plain: toCard({ ...plain, bank: plain.bank - amount }, amount) }
    }
    case "look at the bank":
    case "look at the card": {
      const accountId = one.does === "look at the bank" ? bank : card
      const amount = expectedOn(snapshot, accountId)
      return { ...(await app.checkBalance(checkFor(snapshot, { accountId, amount }))), plain }
    }
    case "lend": {
      const { changeId } = await enter(app, bank, ravi, one.amount)
      const { amount } = one
      return { changeId, plain: { ...plain, bank: plain.bank - amount, ravi: plain.ravi + amount } }
    }
    case "paid back": {
      const amount = Math.floor((plain.ravi * one.part) / 100)
      if (amount < 100) return null
      const { changeId } = await enter(app, ravi, bank, amount)
      return { changeId, plain: { ...plain, bank: plain.bank + amount, ravi: plain.ravi - amount } }
    }
    case "call it even": {
      if (plain.ravi === 0) return null
      const categoryId = categoryOf("Food").id
      const about = { id: newId(), personId: ravi, balance: plain.ravi, categoryId, ends: [] }
      return { ...(await app.settlePerson(about)), plain: { ...plain, ravi: 0 } }
    }
    case "save": {
      const { changeId } = await enter(app, bank, savings, one.amount)
      const { amount } = one
      return {
        changeId,
        plain: { ...plain, bank: plain.bank - amount, savings: plain.savings + amount },
      }
    }
  }
}

it("holds every evening what plain sums say, and says what is safe", time, async () => {
  const seen = new Map<string, number>()
  await fc.assert(
    fc.property(drawn, async (draw) => {
      const begin = start(draw)
      const { terms } = begin
      let { plain } = begin
      const app = await open(begin)
      const said: string[] = []
      const agrees = async (what: string) => {
        said.push(`${app.clock.today} ${what}`)
        const snapshot = await app.snapshot()
        const holds = {
          ...Object.fromEntries(
            snapshot.accounts.map(({ account, balance }) => [account.name, balance]),
          ),
          "Safe to spend": safeToSpend(snapshot).raw,
        }
        const loans = Object.entries(plain.loans).map(
          ([name, { owed }]) => [name, 0 - owed] as const,
        )
        const expected = {
          ...{ "Main bank": plain.bank, Savings: plain.savings, Ravi: plain.ravi },
          ...{ "Everyday card": 0 - plain.card },
          ...Object.fromEntries(loans),
          "Safe to spend": plainSafe(plain, terms, app.clock.today),
        }
        expect(holds, said.slice(-9).join("\n")).toEqual(expected)
        return snapshot
      }
      for (let night = 0; night < nights; night++) {
        const today = addDays(first, night)
        app.clock.today = today
        app.clock.now = Date.parse(`${today}T03:30:00Z`)
        if (night > 0) plain = evening(plain, terms, addDays(today, -1))
        await runJob(app)
        if (Number(today.slice(8)) === terms.payday) {
          await app.settle({ itemId: idOf("Salary"), date: today, result: "paid" })
          plain = { ...plain, bank: plain.bank + terms.salary }
        }
        if (night % draw.every === 0) {
          const amount = draw.shops[(night / draw.every) % draw.shops.length] ?? 0
          app.clock.now += 1_000
          await enter(app, card, null, amount)
          plain = { ...plain, card: plain.card + amount }
        }
        let snapshot = await agrees("in the morning")
        for (const { act: one, on, undoes } of draw.acts) {
          if (on !== night) continue
          app.clock.now += 1_000
          const done = await doIt(app, one, { plain, terms, snapshot })
          if (done === null) continue
          seen.set(one.does, (seen.get(one.does) ?? 0) + 1)
          const before = plain
          plain = done.plain
          snapshot = await agrees(JSON.stringify(one))
          if (!undoes) continue
          await app.undo(done)
          plain = before
          snapshot = await agrees(`Undo of ${one.does}`)
        }
      }
    }),
    { numRuns: Math.ceil(cases / 100) },
  )
  const all = [
    ...["borrow", "call it even", "cleared", "lend", "look at the bank", "look at the card"],
    ...["move", "new loan", "paid back", "pay bill", "pay loan", "plan", "save"],
  ]
  // A few households cannot have all of it.
  const missing = all.filter((one) => !seen.has(one))
  expect(missing.length, missing.join(", ")).toBeLessThanOrEqual(cases < 20_000 ? 2 : 0)
})
