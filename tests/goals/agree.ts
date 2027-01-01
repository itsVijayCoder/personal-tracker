import { expect } from "vitest"
import {
  behaviourOf,
  type EntryFilter,
  isCounted,
  type SeenEntry,
  whereItGoes,
} from "../../src/modules/money/domain"
import {
  ahead,
  debtOf,
  mustBeConfirmed,
  openPeople,
  planBar,
  project,
  safeToSpend,
  sidesIn,
  type MoneySnapshot,
} from "../../src/modules/timeline/domain"
import { addDays, type DateKey } from "../../src/shared/date"
import { runJob } from "../card-bills/play"
import type { MoneyApp } from "../memory/money-app"
import { inAnyOrder } from "../months/in-any-order"
import { plainHistory, plainMonth } from "../months/plain-months"
import { rowsIn } from "./households"

/* Income, Spending, Plan and Accounts each have a reader of their own. Here they are held together. */

const sum = (all: readonly { amount: number }[]) =>
  all.reduce((total, { amount }) => total + amount, 0)
const sorted = <T extends { id: string }>(all: readonly T[]) =>
  all.toSorted((one, other) => (one.id < other.id ? -1 : 1))

/** Every entry of some days that a list shows, page after page. */
async function allEntries(
  app: MoneyApp,
  show: EntryFilter,
  { start: from, end: to }: { start: DateKey; end: DateKey },
): Promise<readonly SeenEntry[]> {
  const input = { ...{ show, from, to, search: "" }, amounts: "shown" as const }
  let page = await app.entries(input)
  const all = [...page.entries]
  while (page.next !== null) {
    const [date = "", enteredAt, id = ""] = page.next.split("/")
    const after = { date: date as DateKey, enteredAt: Number(enteredAt), id }
    page = await app.entries({ ...input, after })
    all.push(...page.entries)
  }
  return all
}

/** The four pages of Money say the same about the same money. A month starts on that day of each. */
export async function screensAgree(app: MoneyApp, monthStarts: number): Promise<void> {
  const { today } = app.clock
  const [lists, { snapshot }, month, history] = [
    ...[await app.lists(), await app.home()],
    ...[await app.month({}), await app.history({ months: 6 })],
  ] as const
  const all = [...lists.accounts, ...lists.people]

  // Accounts, and what every figure of Home and Plan is made of.
  const listed = sorted(all).map(({ id, balance }) => ({ id, balance }))
  const held = sorted(snapshot.accounts.map(({ account: { id }, balance }) => ({ id, balance })))
  expect(held, "balances on Plan and on Accounts").toEqual(listed)

  // Plan: the bar is what the accounts that count hold, and its last part is the figure above it.
  const { safe } = ahead(snapshot)
  const { parts, held: inBar, over } = planBar(safe)
  const counted = lists.accounts.filter((one) => isCounted(one))
  const there = counted.reduce((total, { balance }) => total + balance, 0)
  expect(inBar, "the bar and the accounts").toBe(there)
  expect(sum(parts), "the parts of the bar").toBe(there + over)
  expect(parts.find(({ of }) => of === "safe")?.amount, "the figure of Plan").toBe(safe.amount)
  expect(sum(safe.lines), "How?").toBe(safe.amount)

  // Plan: who owes whom, and what is owed on loans with the payment that the page of each says.
  const open = openPeople(snapshot).map(({ id, balance }) => ({ id, balance }))
  const people = lists.people.filter(({ balance }) => balance !== 0)
  expect(sorted(open), "people").toEqual(sorted(people.map(({ id, balance }) => ({ id, balance }))))
  const debt = debtOf(snapshot)
  const loans = lists.accounts.filter(({ behaviour }) => behaviourOf(behaviour).addsInterest)
  const owed = loans.reduce((total, { balance }) => total + Math.max(0, 0 - balance), 0)
  expect(debt.left, "owed on loans").toBe(owed)
  for (const { id, state } of debt.loans) {
    const payment = loans.find((one) => one.id === id)?.payment
    if (state !== null) expect(payment?.amount, "the payment of a loan").toBe(state.payment)
  }

  // Income and Spending: the figure, the list below it, its parts, and the bars of six months.
  const { totals } = month
  const [cameIn, wentOut] = [
    await allEntries(app, "in", month.month),
    await allEntries(app, "out", month.month),
  ]
  const income = cameIn.filter(({ kind }) => kind === "in")
  const refunds = cameIn.filter(({ kind }) => kind === "back")
  expect(sum(income), "Income and its list").toBe(totals.income)
  expect(sum(wentOut) - sum(refunds), "Spending and its list").toBe(totals.spending)
  expect(sum(whereItGoes(totals)), "where it goes").toBe(totals.income)
  expect(sum(totals.byCategory), "the categories").toBe(totals.spending)
  const { spending, toLoans } = totals
  expect(history.months.at(-1)?.flows, "the bars").toEqual({
    ...{ income: totals.income, spending, toLoans },
  })

  // Both months and the history say what every row says, one after the other.
  const plain = { rows: await rowsIn(app), monthStarts, today }
  expect(inAnyOrder(totals), "the slow month").toEqual(plainMonth(plain, today).totals)
  const slow = plainHistory(plain, 6)
  expect(history.months.map(({ start, end, flows }) => ({ start, end, flows }))).toEqual(
    slow.months,
  )
  const ends = (of: typeof slow.balances) =>
    sorted(of.map(({ accountId: id, ends }) => ({ id, ends: [...ends] })))
  expect(ends([...history.balances].map((one) => ({ ...one, ends: [...one.ends] })))).toEqual(
    ends(slow.balances),
  )
  const last = history.balances.map(({ accountId: id, ends }) => ({ id, balance: ends.at(-1) }))
  expect(sorted(last), "the end of the history and Accounts").toEqual(listed)
}

const heldIn = ({ accounts }: MoneySnapshot) =>
  accounts.reduce(
    (total, { account, balance }) => (isCounted(account) ? total + balance : total),
    0,
  )

/** The evenings to come, and how much of each somebody has to say has come first. */
function evenings(snapshot: MoneySnapshot): readonly { balance: number; unsaid: number }[] {
  const sides = sidesIn(snapshot)
  let unsaid = 0
  return project(snapshot).map(({ balance, movements }) => {
    for (const move of movements) {
      if (move.of !== "item" || move.awaited || !mustBeConfirmed(move.item, sides)) continue
      expect(sides.isPerson(move.item.accountId), "counted on what a friend is to pay").toBe(false)
      unsaid += sum(move.effects.filter(({ accountId }) => sides.counts(accountId)))
    }
    return { balance, unsaid }
  })
}

/**
 * What has left for the bills of cards on which a planned payment waits for an answer, and was not
 * said before. Until somebody answers, the app keeps both (section 9 of the spec).
 */
async function takenBeside(app: MoneyApp, first: MoneySnapshot, now: MoneySnapshot) {
  const { counts } = sidesIn(now)
  const asked = new Set(
    (project(now)[0]?.movements ?? []).flatMap((move) =>
      move.of === "item" && move.due < now.today ? [move.item.toAccountId] : [],
    ),
  )
  const isAsked = (cardId: string | null) => asked.has(cardId)
  const taken = (await app.rows("transactions")).filter(
    (one) => one.assumed && one.itemId === null && one.date >= first.today && counts(one.accountId),
  )
  const said = project(first).flatMap(({ date, movements }) =>
    movements.flatMap((move) =>
      move.of === "card-bill" && date < now.today && isAsked(move.card.id)
        ? move.effects.filter(({ accountId }) => counts(accountId))
        : [],
    ),
  )
  return Math.max(0, sum(taken.filter((one) => isAsked(one.toAccountId))) + sum(said))
}

/**
 * Days go by, and nobody does or says anything. No evening is then lower than was said, and safe to
 * spend is no lower either for as long as it has to last to the same payday. Only money that somebody
 * has to confirm can be missing, and a bill beside the payment that may be it, and no more than that. Says how many days could be held to it.
 */
export async function nobodyActs(app: MoneyApp, days: number): Promise<number> {
  const first = await app.snapshot()
  const said = evenings(first)
  const { raw, window } = safeToSpend(first)
  let compared = 0
  for (let day = 1; day <= days; day++) {
    app.clock.today = addDays(app.clock.today, 1)
    app.clock.now += 86_400_000
    await runJob(app)
    const now = await app.snapshot()
    const [yesterday, tonight] = [said[day - 1], said[day]]
    if (yesterday === undefined || tonight === undefined) throw new Error("not so far ahead")
    const beside = await takenBeside(app, first, now)
    expect(heldIn(now), `the evening of day ${String(day - 1)}`).toBeGreaterThanOrEqual(
      yesterday.balance - yesterday.unsaid - beside,
    )
    const next = safeToSpend(now)
    if (window.covers !== "until-payday" || next.window.to !== window.to) continue
    if (next.window.covers !== "until-payday") continue
    compared++
    expect(next.raw, `safe to spend on day ${String(day)}`).toBeGreaterThanOrEqual(
      raw - tonight.unsaid - beside,
    )
  }
  return compared
}
