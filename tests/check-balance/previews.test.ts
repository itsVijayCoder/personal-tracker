import * as fc from "fast-check"
import { expect, it } from "vitest"
import { homeAfter } from "../../src/modules/entry/domain"
import { withPaid } from "../../src/modules/entry/domain/offers"
import {
  type AccountInput,
  billOfDay,
  billsAsked,
  cardBills,
  type Entry,
  entryFrom,
  type EntryInput,
  type ListedAccount,
  type MoneyLists,
  nextOn,
  payoffTogether,
} from "../../src/modules/money/domain"
import {
  withAccount,
  withAccountAgain,
  withGoal,
  withGoalsHeld,
  withoutAccount,
  withoutGoal,
} from "../../src/modules/money/ui/previews"
import {
  clearedLoans,
  debtOf,
  type Home,
  isLoanPayment,
  type Item,
  knownFrom,
  type MoneySnapshot,
  nextPayment,
  nextToPay,
  openOccurrences,
  payoffWith,
  planFor,
  project,
  raised,
  type Rule,
  safeToSpend,
  type StoredItem,
  withItem,
} from "../../src/modules/timeline/domain"
import { addDays, addMonths, type DateKey } from "../../src/shared/date"
import { AppError } from "../../src/shared/errors"
import type { Paise } from "../../src/shared/money"
import { newId } from "../../src/shared/id"
import { runJob } from "../card-bills/play"
import { cardInUse, cardSinceCheck } from "../fixtures/card-in-use"
import {
  accountRow,
  cardRow,
  checkRow,
  goalRow,
  idOf,
  itemRow,
  settlementRow,
  startTypes,
  typeOf,
} from "../fixtures/lists"
import { type MoneyApp, openMoney } from "../memory/money-app"
import { cases, time } from "../properties/check-rows"

/*
 * What a screen shows before something is stored is what is stored then: the next dates and amounts,
 * what every day ahead has, safe to spend, and when each loan is gone. And no date moves that nobody
 * changed.
 *
 * Left out, as no screen says it: the figures after an entry opens a closed loan again ("Safe to
 * spend depends on its next payment"), what new terms of a loan do to safe to spend (the form says
 * nothing of it), and the first day of a payment that starts again. That day has rules of its own
 * here. Known, and not drawn here: the screen does not know what becomes of an ordinary bill that was
 * settled more than 62 days ago, until the server has answered.
 *
 * Entries that pay a planned date, a friend or a bill are in `loan-gifts`, `paying-back` and
 * `card-bills`, and a check of a balance is in `any-figure`.
 */

const today: DateKey = "2026-12-25"
const loans = ["Bike loan", "Car loan"] as const
const [bank, savings, card] = [idOf("Main bank"), idOf("Savings"), idOf("Everyday card")]
const rupees = (most: number) => fc.integer({ min: 1, max: most }).map((one) => one * 500_00)
const days = fc.constantFrom(1, 5, 12, 20, 28)
const which = fc.constantFrom(...loans)

const terms = fc.record(
  {
    payment: fc.constantFrom(500_00, 900_00, 2_000_00),
    paymentDay: days,
    rateBps: fc.constantFrom(null, 0, 1_200, 2_400),
    paidFromId: fc.constantFrom(bank, savings),
  },
  { requiredKeys: [] },
)
const act = fc.oneof(
  { weight: 4, arbitrary: fc.record({ does: fc.constant("plan"), extra: rupees(6) }) },
  { weight: 5, arbitrary: fc.record({ does: fc.constant("terms"), loan: which, terms }) },
  { weight: 5, arbitrary: fc.record({ does: fc.constant("end"), moves: fc.boolean() }) },
  { weight: 6, arbitrary: fc.record({ does: fc.constant("back"), loan: which, terms }) },
  { weight: 4, arbitrary: fc.record({ does: fc.constant("close"), loan: which }) },
  { weight: 4, arbitrary: fc.record({ does: fc.constant("borrow"), loan: which, sum: rupees(8) }) },
  {
    weight: 5,
    arbitrary: fc.record({
      ...{ does: fc.constant("pay"), loan: which, sum: rupees(4), clears: fc.boolean() },
      late: fc.constantFrom(0, 0, 3),
    }),
  },
  { weight: 4, arbitrary: fc.record({ does: fc.constant("change"), sum: rupees(6) }) },
  { weight: 4, arbitrary: fc.record({ does: fc.constant("delete") }) },
  {
    weight: 4,
    arbitrary: fc.record({
      ...{ does: fc.constant("date"), loan: which },
      result: fc.constantFrom("paid", "skipped"),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      ...{
        does: fc.constant("ahead"),
        loan: which,
        sum: rupees(4),
        in: fc.integer({ min: 1, max: 40 }),
      },
      ...{ gives: fc.boolean(), repeats: fc.boolean() },
    }),
  },
  {
    weight: 8,
    arbitrary: fc.record({
      ...{ does: fc.constant("move"), sum: rupees(4), isNew: fc.boolean(), loan: which, day: days },
    }),
  },
  { weight: 1, arbitrary: fc.record({ does: fc.constant("shop"), sum: rupees(4) }) },
  {
    weight: 3,
    arbitrary: fc.record({
      does: fc.constantFrom("goal", "goal terms", "hold", "end goal"),
      part: fc.nat(100),
    }),
  },
)
type Act = typeof act extends fc.Arbitrary<infer T> ? T : never

const owed = fc.oneof(fc.constant(0), fc.constant(400_00), rupees(20))
const stepOf = (one: fc.Arbitrary<Act>, wait: fc.Arbitrary<number>) =>
  fc.record({
    ...{ act: one, wait, runsJob: fc.constantFrom(true, true, false) },
    undoes: fc.constantFrom(false, false, true),
  })
const soon = fc.constantFrom(0, 0, 1, 3, 9)
const onBike = { loan: fc.constant(loans[0]), terms }
const near = fc.constantFrom(0, 0, 0, 1, 3)
/** Days of January, on which another day of that month is still to come. */
const inJanuary = fc.constantFrom(0, 8, 13, 18)
const back = stepOf(fc.record({ does: fc.constant("back"), ...onBike }), near)
const newTerms = stepOf(fc.record({ does: fc.constant("terms"), ...onBike }), near)
const close = fc.constant<Act>({ does: "close", loan: loans[0] })
const end = fc.constantFrom<Act>({ does: "end", moves: false }, { does: "end", moves: true })
const payAll = fc.constant<Act>({ does: "pay", loan: loans[0], sum: 0, clears: true, late: 0 })
/** How a payment comes to wait for its first day, with what changes before that. */
const waits = fc
  .oneof(
    // It ends, something is borrowed, and it starts again.
    fc.tuple(stepOf(end, inJanuary), back, back, newTerms),
    // The loan is closed, gets new terms, and is shown again.
    fc.tuple(stepOf(close, inJanuary), newTerms, newTerms, back, newTerms),
    // Both, one after the other.
    fc.tuple(
      ...[stepOf(end, inJanuary), back, back, stepOf(payAll, near)],
      ...[stepOf(close, near), newTerms, back],
    ),
  )
  .map((steps) =>
    steps.map((step, index) => ({ ...step, undoes: step.undoes && index === steps.length - 1 })),
  )
const drawn = fc.record({
  ...{ bike: owed, car: owed, billed: fc.constantFrom(0, 1_500_00, 6_000_00) },
  ...{ bikeDay: days, carDay: days },
  /** The card was in use for months, as most are. */
  inUse: fc.constantFrom(true, true, true, false),
  /** Both were paid in the month before already, or are paid for the first time soon. */
  hasBegun: fc.boolean(),
  first: fc.option(waits, { freq: 2 }),
  steps: fc.array(stepOf(act, fc.oneof(soon, fc.nat(25), fc.nat(70))), {
    ...{ minLength: 3, maxLength: 9 },
  }),
})
type Drawn = typeof drawn extends fc.Arbitrary<infer T> ? T : never

const firstOf = (day: number, hasBegun: boolean) =>
  hasBegun ? addMonths("2026-11-01", 0, day) : nextOn(day, today)

const open = ({ first, bike, car: onCar, billed, bikeDay, carDay, hasBegun, inUse }: Drawn) => {
  const ofCard = (inUse ? cardInUse : cardSinceCheck)(billed)
  return openMoney({
    accountTypes: startTypes,
    accounts: [
      accountRow("Main bank"),
      accountRow("Savings", { position: 1, typeId: typeOf("Savings").id }),
      cardRow("Everyday card", { position: 2, statementDay: 10, dueDay: 28, paidFromId: bank }),
      ...loans.map((name, index) =>
        accountRow(name, { position: 3 + index, typeId: typeOf("Loan").id }),
      ),
    ],
    balanceChecks: [
      checkRow("Main bank", 60_000_00, { date: "2026-12-20", checkedAt: 1 }),
      checkRow("Savings", 30_000_00, { date: "2026-12-20", checkedAt: 1 }),
      ...ofCard.balanceChecks,
      checkRow("Bike loan", first === null ? -bike : 0, { date: "2026-12-20", checkedAt: 1 }),
      checkRow("Car loan", -onCar, { date: "2026-12-20", checkedAt: 1 }),
    ],
    transactions: ofCard.transactions,
    goals: [goalRow("Trip", { opening: 4_000_00 })],
    items: [
      itemRow("Salary", {
        ...{ entryKind: "in", label: "income", amount: 40_000_00, isMainIncome: true },
        startsOn: "2027-01-01",
      }),
      itemRow("Rent", { amount: 9_000_00, startsOn: "2027-01-07" }),
      itemRow("To savings", {
        ...{ entryKind: "move", label: "move", toAccountId: savings, amount: 1_000_00 },
        startsOn: "2027-01-15",
      }),
      ...(
        [
          ["Bike loan", bikeDay, 1_200],
          ["Car loan", carDay, 900],
        ] as const
      ).map(([name, day, rateBps]) =>
        itemRow(name, {
          ...{ entryKind: "move", label: "loan", toAccountId: idOf(name), seriesId: idOf(name) },
          ...{ startsOn: firstOf(day, hasBegun), rule: { repeats: "month", every: 1, day } },
          ...{ rateBps, amount: 500_00 },
        }),
      ),
    ],
    settlements: [["Bike loan", bikeDay] as const, ["Car loan", carDay] as const].flatMap(
      ([name, day]) =>
        [firstOf(day, hasBegun), addMonths(firstOf(day, hasBegun), 1, day)]
          .filter((due) => due <= today)
          .map((due) => settlementRow(name, due, { result: "skipped" })),
    ),
  })
}

/** A loan is paid by one item after the other. */
const nameOf = (item: Item) => (isLoanPayment(item) ? (item.toAccountId ?? "") : item.name)

/** What is open now and in the next months, with what it takes and from where. */
const datesIn = (snapshot: MoneySnapshot) =>
  snapshot.items
    .flatMap((state) =>
      openOccurrences(state, snapshot.today, addDays(snapshot.today, 100)).map(({ due }) => ({
        of: nameOf(state.item),
        ...{ due, amount: state.item.amount, from: state.item.accountId },
      })),
    )
    .toSorted((one, two) => `${one.of} ${one.due}`.localeCompare(`${two.of} ${two.due}`))

/** Every figure that a page makes of the facts. */
function shownBy(snapshot: MoneySnapshot) {
  const { accounts } = snapshot
  const { left, loans: owing, states } = debtOf(snapshot)
  return {
    dates: datesIn(snapshot),
    holds: Object.fromEntries(accounts.map(({ account, balance }) => [account.name, balance])),
    safe: [
      safeToSpend(snapshot).raw,
      ...[12, 50].map((ahead) => {
        const payday = addDays(snapshot.today, ahead)
        return safeToSpend({ ...snapshot, mainIncome: { payday, late: null } }).raw
      }),
    ],
    evenings: project(snapshot, 60).map(({ balance }) => balance),
    left,
    loans: owing.map(({ name, owed: still, payerId, state, alone }) => ({
      ...{ name, still, payerId, pays: state?.payment, next: state?.nextPayment, alone },
    })),
    gone: payoffTogether(states),
    leaves: owing.map(({ id }) => nextPayment(snapshot, id)),
  }
}

/** Nothing that somebody left alone has another date, or takes another amount or account. */
function stays(before: MoneySnapshot, after: MoneySnapshot, but: readonly string[], what: string) {
  const others = (snapshot: MoneySnapshot) =>
    datesIn(snapshot).filter(({ of }) => !but.includes(of))
  expect(others(after), `${what}: dates that nobody changed`).toEqual(others(before))
}

const paymentsIn = async (app: MoneyApp, loanId: string): Promise<StoredItem[]> =>
  (await app.rows("items"))
    .filter((item) => isLoanPayment(item) && item.toAccountId === loanId)
    .toSorted(
      (one, two) => two.startsOn.localeCompare(one.startsOn) || two.id.localeCompare(one.id),
    )

/** The dates of a loan that are over, as they were paid or skipped. */
async function doneOf(app: MoneyApp, loanId: string): Promise<DateKey[]> {
  const ids = new Set((await paymentsIn(app, loanId)).map(({ id }) => id))
  return (await app.rows("settlements"))
    .filter(({ itemId, result }) => ids.has(itemId) && result !== "reopened")
    .map(({ date }) => date)
}
const monthOf = (day: DateKey) => day.slice(0, 7)

/** A loan is as the form has it: of the version, and since when it holds, only the server knows. */
const plain = ({ accounts, goals, setAside, payAccountId }: MoneyLists) => ({
  ...{ goals, setAside, payAccountId },
  accounts: accounts.map(({ loan, ...one }: ListedAccount) => ({
    ...{ ...one, stops: null, used: null },
    loan: loan && { rateBps: loan.rateBps, paymentDay: loan.paymentDay },
  })),
})

const formOf = (account: ListedAccount, change: AccountInput["details"]): AccountInput => {
  const { id, version, name, typeId, behaviour, colour, loan, payment } = account
  if (loan === null || payment === null) throw new Error("no loan")
  return {
    ...{ id, version, name, typeId, behaviour, colour, opening: null },
    details: {
      ...{ rateBps: loan.rateBps, paymentDay: loan.paymentDay },
      ...{ payment: payment.amount, paidFromId: payment.paidFromId, ...change },
    },
  }
}

const typed = (app: MoneyApp, from: string, to: string | null, amount: Paise): EntryInput => ({
  ...{ id: newId(), version: 0, kind: to === null ? "out" : "move", note: "" },
  ...{ accountId: from, toAccountId: to, amount, date: app.clock.today, categoryId: null },
  ...{ beforeCheck: false, toBeforeCheck: false },
})

/** It owes something, and nothing is planned to pay it. To save it starts its payment again. */
const isStopped = ({ closed, payment, balance }: ListedAccount) =>
  !closed && payment?.stopped === true && balance < 0

interface Done {
  changeId: string | null
}

/** Does one thing as a screen does. Null where there is nothing to do it with. */
async function doIt(
  app: MoneyApp,
  one: Act,
  { home, lists, entered }: { home: Home; lists: MoneyLists; entered: string[] },
): Promise<{ done: Done; what: string } | null> {
  const { snapshot } = home
  const now = async () => (await app.home()).snapshot
  // One that was closed before anything happened on it is gone.
  const named = (name: string) => lists.accounts.find((account) => account.name === name)
  const noMonthTwice = async (loanId: string, what: string) => {
    const due = (facts: MoneySnapshot) =>
      datesIn(facts).flatMap((date) => (date.of === loanId ? [monthOf(date.due)] : []))
    const [before, then] = [due(snapshot), due(await now())]
    const done = (await doneOf(app, loanId)).map(monthOf)
    for (const month of then) {
      const times = (all: readonly string[]) => all.filter((other) => other === month).length
      // Somebody started it again in a month that was paid, which asks for one more.
      const most = Math.max(times(before), done.includes(month) ? 0 : 1)
      expect(times(then), `${what}: ${month} comes twice`).toBeLessThanOrEqual(most)
    }
  }
  /**
   * Whether a correction has a loan owe more whose payment was stopped. It goes on then, and the
   * screen says that the rest depends on it.
   */
  const isPaidAgain = (loanId: string | null, then: MoneySnapshot) => {
    const loan = lists.accounts.find(({ id }) => id === loanId)
    const now = then.accounts.find(({ account }) => account.id === loanId)?.balance ?? 0
    return loan?.payment?.stopped === true && now < 0 && now < loan.balance
  }
  /** What the Add screen shows of an entry, and what is there once it is stored. */
  const enter = async (input: EntryInput, before: Entry | null, what: string) => {
    const after = entryFrom(input, before, knownFrom(snapshot))
    const facts = snapshot.cards.find(({ accountId }) => accountId === input.toAccountId)
    const asks = facts !== undefined && billsAsked(facts, after, snapshot.today).length > 0
    const paysBill = asks ? null : undefined
    const shown = homeAfter(home, { before, after, match: null, paysBill }, lists)
    const notFor = snapshot.items.map(({ item }) => item.id)
    const done = await app.saveEntry({ ...input, notFor, ...(asks && { paysBill: null }) })
    const then = await app.home()
    expect({ ...then, snapshot: null }, what).toEqual({ ...shown, snapshot: null })
    if (before !== null && isPaidAgain(before.toAccountId, shown.snapshot)) {
      await goesOnWith(before.toAccountId, shown.snapshot, what)
      return { done, what }
    }
    expect(shownBy(then.snapshot), what).toEqual(shownBy(shown.snapshot))
    stays(snapshot, then.snapshot, [], what)
    return { done, what }
  }
  /** All but the dates of its payment, and what counts on those, is as the screen showed it. */
  const goesOnWith = async (loanId: string | null, shown: MoneySnapshot, what: string) => {
    const sure = (facts: MoneySnapshot) => {
      const { holds, left } = shownBy(facts)
      return { holds, left }
    }
    expect(sure(await now()), what).toEqual(sure(shown))
    const after = (await app.lists()).accounts.find(({ id }) => id === loanId)
    expect(after?.payment?.stopped, `${what}: its payment goes on`).toBe(false)
  }
  switch (one.does) {
    case "plan": {
      const plan = planFor(debtOf(snapshot), one.extra)
      if (plan === null) return null
      const { loan, was, now: pays, payerId, from } = plan
      const shown = raised(snapshot, { loanId: loan.id, amount: pays })
      const done = await app.saveLoanPlan({ loanId: loan.id, was, now: pays, payerId, from })
      const then = await now()
      expect(shownBy(then), "plan").toEqual(shownBy(shown))
      expect(payoffTogether(debtOf(then).states), "slider").toEqual(payoffWith(snapshot, one.extra))
      const first = debtOf(then).loans.find(({ id }) => id === loan.id)?.state
      expect([first?.payment, first?.nextPayment], "plan").toEqual([pays, from])
      stays(snapshot, then, [loan.id], "plan")
      await noMonthTwice(loan.id, "plan")
      return { done, what: "plan" }
    }
    case "terms": {
      const account = named(one.loan)
      if (account === undefined || isStopped(account)) return null
      const input = formOf(account, one.terms)
      const [last] = await paymentsIn(app, account.id)
      if (last === undefined) throw new Error("no payment")
      const done = await app.saveAccount(input)
      expect(plain(await app.lists()), "terms").toEqual(plain(withAccount(lists, input)))
      const then = await now()
      stays(snapshot, then, [account.id], "terms")
      await noMonthTwice(account.id, "terms")
      // Each date keeps its month. One whose new day is over by then goes to the next one. The first
      // payment of all has no month yet, so it can come earlier.
      const over = (await doneOf(app, account.id)).reduce(
        (day, other) => (other > day ? other : day),
        then.today,
      )
      const { payment = 0, paymentDay = 0, paidFromId } = input.details
      const keepsItsMonth = (was: DateKey, is = "never") => {
        const sameMonth = addMonths(was, 0, paymentDay)
        const due = sameMonth > over ? sameMonth : nextOn(paymentDay, over)
        const mayBeEarlier = last.startsOn > over && paymentDay !== account.loan?.paymentDay
        if (mayBeEarlier) expect(is <= due, `${was} became ${is}, not ${due}`).toBe(true)
        else expect(is, `${was} on another day`).toBe(due)
      }
      if (last.status === "ended") {
        // One that waits for its loan to come back is on no screen, but its day is stored.
        const [waits] = await paymentsIn(app, account.id)
        if (last.startsOn > over) keepsItsMonth(last.startsOn, waits?.startsOn)
        return { done, what: account.closed ? "closed terms" : "stopped terms" }
      }
      const ahead = (facts: MoneySnapshot) =>
        datesIn(facts).filter(({ of, due }) => of === account.id && due > over)
      const [next] = ahead(snapshot)
      if (next !== undefined) {
        const [first] = ahead(then)
        expect(first, "terms").toMatchObject({ amount: payment, from: paidFromId })
        keepsItsMonth(next.due, first?.due)
      }
      return { done, what: "terms" }
    }
    case "back": {
      const account = named(one.loan)
      if (account?.payment?.stopped !== true) return null
      const [last] = await paymentsIn(app, account.id)
      const ahead = (facts: MoneySnapshot) =>
        datesIn(facts).filter(({ of, due }) => of === account.id && due > facts.today)
      if (account.closed) {
        const done = await app.reopenAccount(account)
        const again = withAccountAgain(lists, account)
        const paid = ({ payment, ...other }: ListedAccount) => ({
          ...{
            ...other,
            payment: payment && other.id === account.id ? { ...payment, stopped: false } : payment,
          },
        })
        // That its payment goes on again is the server's to say.
        expect(plain(await app.lists()), "shown again").toEqual(
          plain({ ...again, accounts: again.accounts.map(paid) }),
        )
        const then = await now()
        const waited = last?.startsOn ?? "never"
        // One whose new terms wait for it starts on the day that they wait for.
        const isWaiting = last?.endsOn != null && last.endsOn < waited && waited > then.today
        if (isWaiting) expect(ahead(then)[0]?.due, "waited for").toBe(waited)
        stays(snapshot, then, [account.id], "shown again")
        return { done, what: isWaiting ? "shown again as it waited" : "shown again" }
      }
      if (account.balance >= 0)
        return enter(typed(app, account.id, bank, 3_000_00), null, "borrow again")
      const input = formOf(account, one.terms)
      const done = await app.saveAccount(input)
      expect(plain(await app.lists()), "started again").toEqual(plain(withAccount(lists, input)))
      const then = await now()
      // On the next such day that is not over. Somebody asks for it, also in a month that was paid.
      const [first] = ahead(then)
      const { payment = 0, paymentDay = 0, paidFromId } = input.details
      expect(first, "started again").toMatchObject({ amount: payment, from: paidFromId })
      const over = [then.today, ...(await doneOf(app, account.id))].toSorted().at(-1) ?? then.today
      expect(first?.due, "started again").toBe(nextOn(paymentDay, over))
      stays(snapshot, then, [account.id], "started again")
      return { done, what: "started again" }
    }
    case "end": {
      const [cleared] = clearedLoans(snapshot)
      if (cleared === undefined) return null
      // That of today has nothing to pay either.
      const ended = {
        ...snapshot,
        items: snapshot.items.filter(
          ({ item }) => !isLoanPayment(item) || item.toAccountId !== cleared.id,
        ),
      }
      const next = one.moves ? nextToPay(debtOf(snapshot)) : null
      const to =
        next?.state == null || next.payerId === null
          ? null
          : { loanId: next.id, was: next.state.payment, payerId: next.payerId }
      const shown =
        to === null ? ended : raised(ended, { loanId: to.loanId, amount: to.was + cleared.amount })
      const done = await app.endLoanPayment({ loanId: cleared.id, amount: cleared.amount, to })
      const then = await now()
      const what = to === null ? "stop" : "move the payment"
      expect(shownBy(then), what).toEqual(shownBy(shown))
      stays(snapshot, then, [cleared.id, to?.loanId ?? ""], what)
      if (to !== null) await noMonthTwice(to.loanId, what)
      return { done, what }
    }
    case "close": {
      const account = named(one.loan)
      if (account === undefined || account.closed || account.balance !== 0) return null
      const input = { id: account.id, version: account.version, insteadId: null }
      const done = await app.closeAccount(input)
      const then = await app.lists()
      const isThere = then.accounts.some(({ id }) => id === account.id)
      const shown = withoutAccount(lists, input)
      if (isThere) {
        const stopped = (all: MoneyLists) => ({
          ...all,
          accounts: all.accounts.map((other) =>
            other.id === account.id && other.payment
              ? { ...other, payment: { ...other.payment, stopped: true } }
              : other,
          ),
        })
        expect(plain(then), "close").toEqual(plain(stopped(shown)))
      }
      stays(snapshot, await now(), [account.id], "close")
      return { done, what: "close" }
    }
    case "borrow": {
      const from = named(one.loan)
      if (from === undefined || from.closed) return null
      return enter(typed(app, from.id, bank, one.sum), null, "borrow")
    }
    case "pay": {
      const to = named(one.loan)
      if (to === undefined) return null
      const amount = one.clears ? 0 - to.balance : Math.min(one.sum, 0 - to.balance)
      if (to.closed || amount <= 0) return null
      const input = typed(app, bank, to.id, amount)
      entered.push(input.id)
      return enter({ ...input, date: addDays(input.date, -one.late) }, null, "pay")
    }
    case "ahead": {
      const to = named(one.loan)
      if (to === undefined || to.closed) return null
      const startsOn = addDays(snapshot.today, one.in)
      const day = Number(startsOn.slice(8))
      const rule: Rule = one.repeats ? { repeats: "month", every: 1, day } : { repeats: "once" }
      const input = {
        ...{ id: newId(), version: 0, entryKind: "move" as const, label: "move" as const },
        ...{ name: `Plan ${newId().slice(0, 8)}`, amount: one.sum, categoryId: null, goalId: null },
        ...{ accountId: one.gives ? to.id : bank, toAccountId: one.gives ? bank : to.id, rule },
        ...{ startsOn, isMainIncome: false, trialEnds: null, tracksUse: false, cancelUrl: null },
      }
      const shown = withItem(snapshot, { ...input, seriesId: input.id, endsOn: null })
      const done = await app.saveItem(input)
      const then = await now()
      expect(shownBy(then), "planned").toEqual(shownBy(shown))
      stays(snapshot, then, [input.name], "planned")
      return { done, what: "planned" }
    }
    case "shop":
      return enter(typed(app, card, savings, one.sum), null, "cash")
    case "change":
    case "delete": {
      const id = entered.at(-1)
      const row = (await app.rows("transactions")).find((entry) => entry.id === id)
      if (row === undefined || row.itemId !== null) return null
      const of = lists.accounts.find((account) => account.id === row.toAccountId)
      // It can be open again then, and the screen says that the rest depends on its payment.
      if (of?.closed !== false) return null
      const { version, kind, accountId, toAccountId, categoryId, date, note } = row
      const { beforeCheck, toBeforeCheck } = row
      const input = {
        ...{ id: row.id, version, kind, accountId, toAccountId, categoryId, date, note },
        ...{ beforeCheck, toBeforeCheck },
      }
      if (one.does === "change") return enter({ ...input, amount: one.sum }, row, "change")
      const shown = homeAfter(
        home,
        { before: row, after: null, match: null, paysBill: undefined },
        lists,
      )
      const done = await app.removeEntry({ id: row.id, version })
      if (isPaidAgain(row.toAccountId, shown.snapshot))
        await goesOnWith(row.toAccountId, shown.snapshot, "delete")
      else expect(shownBy(await now()), "delete").toEqual(shownBy(shown.snapshot))
      return { done, what: "delete" }
    }
    case "date": {
      const id = idOf(one.loan)
      const payment = snapshot.items.find(
        ({ item }) => isLoanPayment(item) && item.toAccountId === id && item.endsOn === null,
      )
      const next = debtOf(snapshot).loans.find((loan) => loan.id === id)?.state?.nextPayment
      if (payment === undefined || next === undefined) return null
      const itemId = payment.item.id
      const done = await app.settle({ itemId, date: next, result: one.result })
      stays(snapshot, await now(), [id], one.result)
      return { done, what: one.result }
    }
    case "move": {
      const owes = 0 - (named("Everyday card")?.balance ?? 0)
      const amount = Math.min(owes, one.sum)
      const into = named(one.loan)
      if (owes <= 0) return enter(typed(app, card, savings, 6_000_00), null, "cash")
      if (into === undefined || (!one.isNew && into.closed)) return null
      const type = typeOf("Loan")
      const fresh = {
        ...{ id: newId(), version: 0, name: `Loan ${newId().slice(0, 8)}`, typeId: type.id },
        ...{ behaviour: type.behaviour, colour: "ink" as const, opening: 0 },
        details: { rateBps: 2_400, payment: 500_00, paymentDay: one.day, paidFromId: bank },
      }
      const loanId = one.isNew ? fresh.id : into.id
      const done = await app.moveToLoan({
        ...{ id: newId(), cardId: card, amount, loanId, newLoan: one.isNew ? fresh : null },
      })
      const then = await now()
      const after = (await app.lists()).accounts
      expect(after.find(({ id }) => id === card)?.balance, "owed on the card").toBe(amount - owes)
      const made = after.find(({ id }) => id === loanId)
      expect(made?.balance, "owed on the loan").toBe((one.isNew ? 0 : into.balance) - amount)
      // "Nothing is planned to pay it" is as true then as it was before.
      expect(made?.payment?.stopped, "is paid").toBe(one.isNew ? false : into.payment?.stopped)
      stays(snapshot, then, [loanId], "move")
      if (one.isNew) {
        const [first] = datesIn(then).filter(({ of }) => of === loanId)
        expect(first, "the new loan").toMatchObject({
          ...{ due: nextOn(one.day, then.today), amount: 500_00, from: bank },
        })
        return { done, what: "a new loan" }
      }
      const input = { ...typed(app, loanId, card, amount) }
      const entry = entryFrom(input, null, knownFrom(snapshot))
      const facts = snapshot.cards.find(({ accountId }) => accountId === card)
      // It is on the bill that is open on its day. Where that one was taken as paid, it is on none.
      const own = facts && billOfDay(cardBills(facts, then.today), entry, facts)
      const paysBill = own === undefined || own.taken > 0 ? null : own.statementDate
      const open = then.cards
        .filter(({ accountId }) => accountId === card)
        .flatMap((one) => cardBills(one, then.today))
        .find(({ statementDate }) => statementDate === own?.statementDate)
      if (own !== undefined) expect(open?.left, "on its bill").toBe(Math.max(0, own.left - amount))
      const shown = withPaid(snapshot, { entry, before: null, match: null, paysBill })
      expect(shownBy(then), "move").toEqual(shownBy(shown))
      return { done, what: "move" }
    }
    case "goal":
    case "goal terms":
    case "hold":
    case "end goal":
      return aboutGoals(app, one, { home, lists })
  }
}

/** The goals, whose lists are shown before the answer. Nothing ahead changes with them. */
async function aboutGoals(
  app: MoneyApp,
  { does, part }: Extract<Act, { part: number }>,
  { home, lists }: { home: Home; lists: MoneyLists },
) {
  const goal = lists.goals.find(({ ended }) => !ended)
  const more = Math.floor((lists.setAside.free * part) / 100)
  const agrees = async (done: Done, shown: MoneyLists) => {
    expect(plain(await app.lists()), does).toEqual(plain(shown))
    expect(shownBy((await app.home()).snapshot), does).toEqual(shownBy(home.snapshot))
    return { done, what: does }
  }
  if (does === "goal") {
    const name = `Goal ${newId().slice(0, 8)}`
    const fresh = { id: newId(), version: 0, name, target: 9_000_00, monthly: null, opening: more }
    return agrees(await app.saveGoal(fresh), withGoal(lists, fresh))
  }
  if (goal === undefined) return null
  const { id, version, name } = goal
  if (does === "goal terms") {
    const input = { id, version, name, target: 5_000_00 + part, monthly: 200_00 }
    return agrees(await app.saveGoal(input), withGoal(lists, input))
  }
  if (does === "hold") {
    if (more === 0) return null
    const now = goal.holds + more
    const input = { goals: [{ id: newId(), goalId: id, was: goal.holds - goal.short, now }] }
    return agrees(await app.correctGoals(input), withGoalsHeld(lists, input))
  }
  return agrees(await app.endGoal({ id, version }), withoutGoal(lists, { id, version }))
}

/** What has to come up, or the test says little. */
const often = [
  ...["plan", "terms", "closed terms", "shown again as it waited", "started again", "stop"],
  ...["move the payment", "close", "borrow", "pay", "cash", "planned", "borrow again", "undone"],
]
/** What does not come up in every hundred households. */
const seldom = [
  ...["change", "delete", "paid", "skipped", "stopped terms", "shown again"],
  ...["move", "a new loan", "goal", "goal terms", "hold", "end goal"],
]

it("stores what a screen has shown, and moves no date that nobody changed", time, async () => {
  const seen = new Map<string, number>()
  const count = (what: string) => seen.set(what, (seen.get(what) ?? 0) + 1)
  await fc.assert(
    fc.property(drawn, async (draw) => {
      const app = await open(draw)
      const entered: string[] = []
      app.clock.today = today
      const steps = [...(draw.first ?? []), ...draw.steps]
      for (const [index, { wait, runsJob, undoes, act: one }] of steps.entries()) {
        app.clock.today = addDays(app.clock.today, wait)
        app.clock.now = Date.parse(`${app.clock.today}T06:30:00Z`) + index * 1_000
        if (runsJob) await runJob(app)
        const [home, lists] = [await app.home(), await app.lists()]
        try {
          const result = await doIt(app, one, { home, lists, entered })
          if (result === null) continue
          count(result.what)
          if (!undoes || !runsJob || result.done.changeId === null) continue
          await app.undo({ changeId: result.done.changeId })
          const then = (await app.home()).snapshot
          expect(shownBy(then), `Undo of ${result.what}`).toEqual(shownBy(home.snapshot))
          count("undone")
        } catch (error) {
          // What the app refuses, such as more than a loan owes, or to close one that is used.
          if (!(error instanceof AppError)) throw error
          count(`refused: ${error.message}`)
        }
      }
    }),
    { numRuns: Math.ceil(cases / 20) },
  )
  const all = cases < 20_000 ? often : [...often, ...seldom]
  expect(all.filter((what) => !seen.has(what))).toEqual([])
})
