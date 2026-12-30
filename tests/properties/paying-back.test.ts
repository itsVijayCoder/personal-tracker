import * as fc from "fast-check"
import { expect, it } from "vitest"
import { findCards } from "../../src/modules/decisions/domain"
import { doubtsAbout, homeAfter, matchesOf } from "../../src/modules/entry/domain"
import {
  type EntryInput,
  entryFrom,
  paysTheSame,
  type StoredEntry,
} from "../../src/modules/money/domain"
import {
  afterCheck,
  knownFrom,
  type MoneySnapshot,
  openOccurrences,
  payingBack,
  repeatingIn,
  safeToSpend,
  settledDays,
  stillHappens,
} from "../../src/modules/timeline/domain"
import { addDays, type DateKey } from "../../src/shared/date"
import { AppError } from "../../src/shared/errors"
import { newId } from "../../src/shared/id"
import { accountRow, checkRow, formOf, idOf, itemRow, personRow } from "../fixtures/lists"
import { categoryOf, startCategories, startTypes } from "../fixtures/lists"
import { settingsRow } from "../fixtures/settings"
import { screensAgree } from "../goals/agree"
import { checkFor, expectedOn, rowsFor } from "../helpers/check-balance"
import { type MoneyApp, openMoney } from "../memory/money-app"
import { cases, time } from "./check-rows"

/*
 * Anything between somebody and two friends, with what is planned to pay it back. What the screen says
 * before an entry is saved is what is stored, and no plan pays more than is open.
 */

const today: DateKey = "2026-12-25"
const [bank, other] = [idOf("Main bank"), idOf("Other bank")]
const people = [idOf("Ravi"), idOf("Meena")]
const [ravi, meena] = people
if (ravi === undefined || meena === undefined) throw new Error("nobody")

/** Few amounts and near days, so that they often meet. */
const amount = fc.constantFrom(400_00, 1_000_00, 1_500_00, 2_600_00, 3_000_00)
/** To them, or from them. */
const isTo = fc.boolean()
const who = fc.constantFrom(ravi, ravi, ravi, meena)
/** One counts into safe to spend, and the other does not. */
const mine = fc.constantFrom(bank, bank, other)
/** What an entry may pay it mostly does, as only that makes parts. */
const isFor = fc.constantFrom(true, true, true, false)
const which = fc.nat(3)
const steps = {
  plan: fc.record({ do: fc.constant("plan" as const), amount, isTo, who, mine, in: fc.nat(6) }),
  pay: fc.record({ do: fc.constant("pay" as const), amount, isTo, who, mine, isFor }),
  edit: fc.record({ do: fc.constant("edit" as const), which, amount, isFor }),
  /** It was somebody else, or another account of mine. */
  turn: fc.record({
    ...{ do: fc.constant("edit" as const), which, amount, isFor },
    to: fc.constantFrom(ravi, meena, bank, other),
  }),
  remove: fc.record({ do: fc.constant("remove" as const), which }),
  /** To another day, and maybe to another amount or account. */
  move: fc.record({
    ...{ do: fc.constant("move" as const), amount: fc.option(amount, { nil: null }), mine },
    in: fc.integer({ min: 1, max: 9 }),
  }),
  /** Of what waits, or of what time has settled. */
  say: fc.record({ do: fc.constantFrom("not yet" as const, "skip" as const, "settle" as const) }),
  undo: fc.record({ do: fc.constant("undo" as const) }),
  even: fc.record({ do: fc.constant("even" as const), who }),
  end: fc.record({ do: fc.constant("end" as const) }),
  /** The real figure of the bank, with one answer to all that is asked. */
  check: fc.record({
    ...{ do: fc.constant("check" as const), off: amount, isMore: isTo, isPaid: fc.boolean() },
  }),
  /** Now and then so long that nothing of today is recent any more. */
  days: fc.record({
    do: fc.constant("days" as const),
    days: fc.oneof({ weight: 5, arbitrary: fc.integer({ min: 1, max: 6 }) }, fc.constant(70)),
  }),
}
const step = fc.oneof(
  { weight: 2, arbitrary: steps.plan },
  { weight: 6, arbitrary: steps.pay },
  { weight: 3, arbitrary: steps.edit },
  { weight: 2, arbitrary: steps.turn },
  { weight: 2, arbitrary: steps.remove },
  { weight: 2, arbitrary: steps.move },
  { weight: 5, arbitrary: steps.say },
  { weight: 2, arbitrary: steps.undo },
  { weight: 1, arbitrary: steps.even },
  { weight: 1, arbitrary: steps.end },
  { weight: 2, arbitrary: steps.check },
  { weight: 4, arbitrary: steps.days },
)

const sides = (isOut: boolean, own = bank, person = ravi) => ({
  ...{ accountId: isOut ? own : person, toAccountId: isOut ? person : own },
})
const openWith = ({ accounts }: MoneySnapshot, person: string) =>
  accounts.find(({ account }) => account.id === person)?.balance ?? Number.NaN
const openIn = (snapshot: MoneySnapshot) => people.map((person) => openWith(snapshot, person))
interface Sides {
  accountId: string
  toAccountId: string | null
}
const personOf = ({ accountId, toAccountId }: Sides) =>
  people.find((one) => one === accountId || one === toAccountId)
const comingIn = ({ items, today: now }: MoneySnapshot) =>
  items
    .filter((state) => stillHappens(state, now))
    .map(({ item }) => [item.id, item.amount, item.paysBack])

/** What is still to come of each plan. */
const leftIn = ({ items, today: now }: MoneySnapshot) =>
  new Map(
    items
      .filter((state) => state.item.paysBack !== null && stillHappens(state, now))
      .map(({ item }) => [item.id, item.amount]),
  )

/** By their ids, all that time has settled in any case. One that somebody changes is no guess any more. */
const byTime = new Set<string>()
/** What was paid of those whose day passed with nothing left, which is as good as all of it. */
const overAt = new Map<string, number>()

/** What nobody has paid of each plan whose day is not settled, from what is stored. */
async function restIn(app: MoneyApp) {
  const [entries, settlements] = [await app.rows("transactions"), await app.rows("settlements")]
  for (const { id, assumed } of entries) if (assumed) byTime.add(id)
  const items = await app.rows("items")
  return items
    .filter(({ paysBack, startsOn, endsOn }) => {
      // One that was moved has another one in its place.
      return paysBack !== null && (endsOn === null || endsOn >= startsOn)
    })
    .flatMap((item) => {
      const series = items.filter(({ seriesId }) => seriesId === item.seriesId)
      const linked = entries.filter(({ itemId }) => series.some(({ id }) => id === itemId))
      // What went to somebody else, or came from them, pays nothing of it.
      const paid = linked
        .filter((one) => personOf(one) === personOf(item))
        .reduce((sum, one) => sum + one.amount, 0)
      const said = settlements.find(({ itemId }) => itemId === item.id)
      if (said?.result === "paid" && !byTime.has(said.transactionId ?? "")) {
        // Once all of it was paid: a part never ends it before its day is over.
        expect(paid).toBeGreaterThanOrEqual(Math.min(item.amount, overAt.get(item.id) ?? Infinity))
      }
      if (said !== undefined && said.result !== "reopened") return []
      return [{ item, rest: Math.max(0, item.amount - paid), isPaidPartly: linked.length > 0 }]
    })
}

/** All that pays back in one direction is what is left of it, but never more than is open. */
async function expectNoMoreThanOpen(app: MoneyApp) {
  const snapshot = await app.snapshot()
  const [left, rests] = [leftIn(snapshot), await restIn(app)]
  for (const [person, way] of people.flatMap((one) => [[one, 1] as const, [one, -1] as const])) {
    const open = openWith(snapshot, person)
    const plans = rests.filter(({ item }) => {
      return (way === 1 ? item.toAccountId : item.accountId) === person
    })
    // Somebody said that another payment was not it, so it is paid whatever is open.
    for (const { item, rest } of plans.filter((one) => one.item.paysBack === 0)) {
      expect(left.get(item.id) ?? 0).toBe(rest)
    }
    const capped = plans.filter(({ item }) => item.paysBack !== 0)
    const sum = capped.reduce((all, { item }) => all + (left.get(item.id) ?? 0), 0)
    const planned = capped.reduce((all, { rest }) => all + rest, 0)
    expect(sum).toBe(Math.min(planned, Math.max(0, -open * way)))
  }
}

/** Every page that has something of it opens, and they say the same. */
async function expectPagesToOpen(app: MoneyApp) {
  await screensAgree(app, 1)
  const home = await app.home()
  const { snapshot } = home
  findCards(home, String)
  const listed = new Set(repeatingIn(snapshot).map(({ item }) => item.id))
  for (const id of leftIn(snapshot).keys()) expect(listed).toContain(id)
  for (const id of people) {
    const planned = payingBack(snapshot, { id, balance: openWith(snapshot, id) })
    for (const { item } of planned) expect(item.amount).toBeGreaterThan(0)
  }
}

async function goOn(app: MoneyApp, days: number) {
  app.clock.today = addDays(app.clock.today, days)
  app.clock.now += days * 86_400_000
  const before = await app.snapshot()
  const waiting = (await restIn(app)).filter(({ isPaidPartly }) => isPaidPartly)
  const known = (await app.rows("transactions")).length
  const saidBefore = await app.rows("settlements")
  await app.assumeBills()
  // Nobody has said that the rest of one went out.
  const taken = (await app.rows("transactions")).slice(known)
  expect(taken.filter(({ itemId }) => waiting.some(({ item }) => item.id === itemId))).toEqual([])
  // One that a part ended had nothing left: all that was open with the person was paid.
  const after = await app.snapshot()
  const entries = await app.rows("transactions")
  for (const said of await app.rows("settlements")) {
    const by = entries.slice(0, known).find(({ id }) => id === said.transactionId)
    const isNew = saidBefore.every(({ id, version }) => id !== said.id || version !== said.version)
    if (by === undefined || !isNew) continue
    const item = (await app.rows("items")).find(({ id }) => id === said.itemId)
    if (item === undefined) throw new Error("no such item")
    const person = personOf(item) ?? ""
    const way = item.toAccountId === person ? 1 : -1
    expect(-openWith(after, person) * way).toBeLessThanOrEqual(0)
    const series = (await app.rows("items")).filter(({ seriesId }) => seriesId === item.seriesId)
    const parts = entries.filter(({ itemId }) => series.some(({ id }) => id === itemId))
    overAt.set(
      item.id,
      parts.filter((one) => personOf(one) === person).reduce((sum, one) => sum + one.amount, 0),
    )
  }
  // One night after the other, and of one night first what is paid whatever is open.
  const items = await app.rows("items")
  const planOf = (id: string | null) => items.find((item) => item.id === id)?.paysBack ?? 0
  const inOrder = taken.toSorted((one, other) => {
    const byDay = one.date.localeCompare(other.date)
    return byDay || Number(planOf(one.itemId) > 0) - Number(planOf(other.itemId) > 0)
  })
  for (const person of people) {
    let open = openWith(before, person)
    for (const { itemId, amount: paid } of inOrder.filter((one) => one.toAccountId === person)) {
      if (planOf(itemId) > 0) expect(paid).toBeLessThanOrEqual(-open)
      open += paid
    }
  }
}

/** Stores an entry as the form does, with one answer to every question, and holds both together. */
async function save(app: MoneyApp, input: EntryInput, before: StoredEntry | null, isFor: boolean) {
  const home = await app.home()
  const { snapshot } = home
  const typed = entryFrom(input, before, knownFrom(snapshot))
  // One that goes elsewhere pays no more what it paid, as in the form.
  const isTheSame = before !== null && paysTheSame(before, typed, (id) => people.includes(id))
  const after = { ...typed, itemId: isTheSame ? typed.itemId : null }
  // One that is for another amount is switched on by hand.
  const match = isFor ? (matchesOf(after, before, snapshot)[0] ?? null) : null
  const doubts = doubtsAbout(after, { before }, snapshot)
  const notFor = isFor ? [] : doubts.map(({ id }) => id)
  const change = { before, after, match, paysBill: undefined, notFor }
  const said = homeAfter(home, change, await app.lists()).snapshot
  const entry = { ...input, notFor }
  const { changeId } =
    match === null
      ? await app.saveEntry(entry)
      : await app.settle({ itemId: match.id, date: match.due, result: "paid", entry })
  const now = await app.snapshot()
  expect(openIn(said)).toEqual(openIn(now))
  expect(comingIn(said)).toEqual(comingIn(now))
  expect(safeToSpend(said)).toEqual(safeToSpend(now))
  // One that takes the place of what time has settled settles it as well.
  if (match?.replaces.some(({ id }) => byTime.has(id)) === true) byTime.add(after.id)
  const [was, left] = [leftIn(snapshot), leftIn(now)]
  const isBack = match !== null && was.has(match.id) && match.replaces.length === 0
  if (before === null && isBack && after.amount <= (was.get(match.id) ?? 0)) {
    const isAlone = snapshot.items.every(({ item }) => item.paysBack !== 0)
    // It takes from the one that it was said to pay, and from no other.
    if (isAlone) was.set(match.id, (was.get(match.id) ?? 0) - after.amount)
    if (isAlone) expect(new Map([...was].filter(([, rest]) => rest > 0))).toEqual(left)
  }
  if (before === null) {
    for (const id of notFor) if (was.has(id)) expect(left.get(id)).toBe(was.get(id))
  }
  return { changeId, isMatched: match !== null, isElse: notFor.length > 0 }
}

it("what is planned to pay somebody back follows whatever is done", time, async ({ annotate }) => {
  const seen = new Map<string, number>()
  const count = (what: string, is = true) => is && seen.set(what, (seen.get(what) ?? 0) + 1)
  /** What is open, and in how many days all of it is planned to be paid back. */
  const opening = fc.record({
    open: fc.constantFrom(-3_000_00, -3_000_00, 0, 3_000_00),
    planned: fc.option(fc.integer({ min: 0, max: 5 }), { nil: null, freq: 8 }),
  })

  await fc.assert(
    fc.property(
      opening,
      fc.array(step, { minLength: 2, maxLength: 9 }),
      async ({ open, planned }, steps) => {
        const app = await openMoney({
          settings: [settingsRow({ trackingSince: "2026-12-10" })],
          accountTypes: startTypes,
          accounts: [
            accountRow("Main bank"),
            accountRow("Other bank", { position: 1, counts: false }),
            personRow("Ravi"),
            personRow("Meena"),
          ],
          balanceChecks: [
            checkRow("Main bank", 60_000_00),
            checkRow("Other bank", 60_000_00),
            checkRow("Ravi", open),
            checkRow("Meena", -1_000_00),
          ],
          categories: startCategories,
          items:
            planned === null || open === 0
              ? []
              : [
                  itemRow("Planned before", {
                    ...({ entryKind: "move", label: "move", ...sides(open < 0) } as const),
                    ...({ rule: { repeats: "once" }, startsOn: addDays(today, planned) } as const),
                    ...{ amount: Math.abs(open), paysBack: Math.abs(open) },
                  }),
                ],
        })
        app.clock.today = today
        const done: (string | null)[] = []
        for (const one of steps) {
          app.clock.now += 60_000
          const entries = await app.rows("transactions")
          const last = "which" in one ? entries.at(-1 - one.which) : undefined
          // A bill that was paid long ago is not among the facts, whatever becomes of its payment.
          const isOld = last?.itemId != null && last.date <= addDays(app.clock.today, -settledDays)
          const isOfBill = (await app.rows("items")).some(({ id, paysBack }) => {
            return id === last?.itemId && paysBack === null
          })
          if (isOld && isOfBill) continue
          // The other side of it, unless it would go to where it came from.
          const isMove = last?.kind === "move"
          const isSwapped = isMove && "to" in one && one.to !== last.accountId
          const goesTo = isSwapped ? one.to : (last?.toAccountId ?? null)
          const isElsewhere = goesTo !== last?.toAccountId
          const before = await app.snapshot()
          if (one.do === "plan") {
            const startsOn = addDays(app.clock.today, one.in + 1)
            const plan = itemRow("Back", {
              ...({
                entryKind: "move",
                label: "move",
                ...sides(one.isTo, one.mine, one.who),
              } as const),
              ...({ rule: { repeats: "once" }, startsOn, amount: one.amount } as const),
            })
            const { changeId } = await app.saveItem({
              ...formOf(plan, startsOn),
              ...{ id: newId(), version: 0 },
            })
            done.push(changeId)
            const marked = (await app.rows("items")).at(-1)?.paysBack !== null
            count(marked ? "pays back" : "lends more")
          } else if (one.do === "pay" || (one.do === "edit" && last !== undefined)) {
            const entry: EntryInput =
              one.do === "pay"
                ? {
                    ...{ id: newId(), version: 0, kind: "move" },
                    ...sides(one.isTo, one.mine, one.who),
                    ...{ amount: one.amount, date: app.clock.today, note: "", categoryId: null },
                    ...{ beforeCheck: false, toBeforeCheck: false },
                  }
                : {
                    ...{ id: last?.id ?? "", version: last?.version ?? 0 },
                    kind: last?.kind ?? "move",
                    ...{
                      accountId: last?.accountId ?? "",
                      toAccountId: goesTo,
                    },
                    ...{ amount: one.amount, date: last?.date ?? today, note: last?.note ?? "" },
                    categoryId: last?.categoryId ?? null,
                    beforeCheck: last?.beforeCheck ?? false,
                    toBeforeCheck: last?.toBeforeCheck ?? false,
                    ...(isElsewhere && { bill: "reopened" }),
                  }
            const known = one.do === "edit" ? (last ?? null) : null
            const { changeId, isMatched, isElse } = await save(app, entry, known, one.isFor)
            if (changeId !== null) done.push(changeId)
            count(one.do)
            count("matched", isMatched)
            count("something else", isElse)
            const row = (await app.rows("transactions")).find(({ id }) => id === entry.id)
            const isSettled = (await app.rows("settlements")).some(
              ({ transactionId }) => transactionId === entry.id,
            )
            count("a part", isMatched && !isSettled)
            count("less after all", known?.itemId != null && entry.amount < known.amount)
            count("somebody else after all", known?.itemId != null && isElsewhere)
            const paidBefore = isElsewhere ? null : (known?.itemId ?? null)
            expect(row?.itemId ?? null).toBe(paidBefore ?? (isMatched ? row?.itemId : null))
          } else if (one.do === "remove" && last !== undefined) {
            const { id, version, itemId } = last
            const [home, lists] = [await app.home(), await app.lists()]
            const change = { before: last, after: null, match: null, paysBill: undefined }
            const said = homeAfter(home, { ...change, notFor: [] }, lists).snapshot
            const { changeId } = await app.removeEntry({ id, version, bill: "reopened" })
            done.push(changeId)
            const now = await app.snapshot()
            expect(comingIn(said)).toEqual(comingIn(now))
            expect(safeToSpend(said)).toEqual(safeToSpend(now))
            count(itemId === null ? "remove" : "remove what paid it")
          } else if (one.do === "move") {
            const open = before.items.filter((state) => stillHappens(state, before.today))
            const { item } = open.find(({ plan }) => plan !== undefined) ?? {}
            const row = (await app.rows("items")).find(({ id }) => id === item?.id)
            if (row === undefined || item === undefined || item.amount === 0) continue
            // One that waits since a day that is over is paid or skipped first.
            if (row.startsOn < before.today) continue
            const isAlone = (await restIn(app)).length === 1
            const startsOn = addDays(before.today, one.in)
            const person = personOf(row) ?? ""
            const isOut = row.toAccountId === person
            const form = { ...formOf(row, startsOn), ...sides(isOut, one.mine, person) }
            const left = one.amount ?? item.amount
            done.push((await app.saveItem({ ...form, amount: left })).changeId)
            const now = (await app.snapshot()).items.find((state) => {
              return state.item.seriesId === item.seriesId && stillHappens(state, before.today)
            })
            // Beside another one that is due first now, it pays what that leaves.
            if (isAlone) expect(now?.item).toMatchObject({ amount: left, startsOn })
            count("move")
          } else if (one.do === "undo") {
            const changeId = done.pop()
            if (changeId == null) continue
            const isUndone = await app.undo({ changeId }).then(
              () => true,
              (error: unknown) => {
                if (error instanceof AppError) return false
                throw error
              },
            )
            count("undo", isUndone)
          } else if (one.do === "settle") {
            const [due] = before.items.flatMap((state) =>
              openOccurrences(state, before.today, before.today).map(({ due: date }) => ({
                ...{ item: state.item, date },
              })),
            )
            if (due === undefined) continue
            const about = { itemId: due.item.id, date: due.date, result: "paid" } as const
            done.push((await app.settle(about)).changeId)
            const person = personOf(due.item) ?? ""
            const way = due.item.toAccountId === person ? 1 : -1
            expect(openWith(await app.snapshot(), person)).toBe(
              openWith(before, person) + way * due.item.amount,
            )
            count("settle")
          } else if (one.do === "not yet" || one.do === "skip") {
            // Of what waits, and of what time has settled.
            const [due] = before.items.flatMap(({ item, settlements }) =>
              openOccurrences({ item, settlements }, before.today, before.today)
                .map(({ due: date }) => date)
                .concat(
                  settlements
                    .filter(({ transactionId: by }) => before.assumed.some(({ id }) => id === by))
                    .map(({ date }) => date),
                )
                .map((date) => ({ itemId: item.id, date })),
            )
            if (due === undefined) continue
            const result = one.do === "skip" ? "skipped" : "reopened"
            done.push((await app.settle({ ...due, result })).changeId)
            count(one.do)
          } else if (one.do === "even") {
            const { who: personId } = one
            const balance = openWith(before, personId)
            if (balance === 0) continue
            const planned = payingBack(before, { id: personId, balance })
            const { changeId } = await app.settlePerson({
              ...{ id: newId(), personId, balance },
              categoryId: categoryOf(balance > 0 ? "Other" : "Other income").id,
              ends: planned.map(({ item, due }) => ({ itemId: item.id, due, amount: item.amount })),
            })
            done.push(changeId)
            const now = await app.snapshot()
            expect(openWith(now, personId)).toBe(0)
            const left = leftIn(now)
            for (const { item } of planned) expect(left.get(item.id) ?? 0).toBe(0)
            count("even")
          } else if (one.do === "end") {
            const [plan] = [...leftIn(before).keys()]
            const row = (await app.rows("items")).find(({ id }) => id === plan)
            if (row === undefined) continue
            const { changeId } = await app.endItem({ id: row.id, version: row.version })
            if (changeId === null) continue
            done.push(changeId)
            expect(leftIn(await app.snapshot()).get(row.id)).toBeUndefined()
            count("end")
          } else if (one.do === "check") {
            const figure = expectedOn(before, bank) + (one.isMore ? 1 : -1) * one.off
            const names = rowsFor(before, bank, figure).map(
              ({ name }) => [name, one.isPaid] as const,
            )
            const about = { accountId: bank, amount: figure }
            const input = checkFor(before, about, { answers: Object.fromEntries(names) })
            const said = afterCheck(before, input, { now: app.clock.now, idFor: () => newId() })
            if (typeof said === "string") throw new Error(said)
            const entries = await app.rows("transactions")
            done.push((await app.checkBalance(input)).changeId)
            for (const { id } of await app.rows("transactions")) {
              // What time had settled is stored with it.
              if (entries.every((entry) => entry.id !== id)) byTime.add(id)
            }
            const now = await app.snapshot()
            expect(openIn(said.snapshot)).toEqual(openIn(now))
            expect(comingIn(said.snapshot)).toEqual(comingIn(now))
            expect(safeToSpend(said.snapshot)).toEqual(safeToSpend(now))
            count("check")
          } else if (one.do === "days") {
            await goOn(app, one.days)
            // Nothing that is over is there to pay what is lent later.
            const { items, today: now } = await app.snapshot()
            const over = items.filter((state) => {
              const { paysBack, startsOn } = state.item
              const isOpen = state.settlements.every(({ result }) => result === "reopened")
              return paysBack !== null && state.item.amount === 0 && isOpen && startsOn < now
            })
            expect(over).toEqual([])
            count("days")
          }
          await expectNoMoreThanOpen(app)
          await expectPagesToOpen(app)
        }
      },
    ),
    { numRuns: Math.ceil(cases / 5) },
  )
  await annotate(JSON.stringify(Object.fromEntries(seen)))
  const often = [
    ...["pays back", "lends more", "pay", "edit", "matched", "something else", "a part"],
    ...["less after all", "remove", "remove what paid it", "move", "undo", "settle", "days"],
    ...["somebody else after all", "not yet", "skip", "even", "end", "check"],
  ]
  expect(often.filter((what) => !seen.has(what))).toEqual([])
})
