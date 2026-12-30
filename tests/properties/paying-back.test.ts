import * as fc from "fast-check"
import { expect, it } from "vitest"
import { doubtsAbout, homeAfter, matchesOf } from "../../src/modules/entry/domain"
import { type EntryInput, entryFrom, type StoredEntry } from "../../src/modules/money/domain"
import {
  knownFrom,
  type MoneySnapshot,
  openOccurrences,
  safeToSpend,
  stillHappens,
} from "../../src/modules/timeline/domain"
import { addDays, type DateKey } from "../../src/shared/date"
import { AppError } from "../../src/shared/errors"
import { newId } from "../../src/shared/id"
import { accountRow, checkRow, formOf, idOf, itemRow, personRow } from "../fixtures/lists"
import { startCategories, startTypes } from "../fixtures/lists"
import { type MoneyApp, openMoney } from "../memory/money-app"
import { cases, time } from "./check-rows"

/*
 * Anything between somebody and Ravi, with what is planned to pay it back. What the screen says
 * before an entry is saved is what is stored, and no plan pays more than is open.
 */

const today: DateKey = "2026-12-25"
const [bank, other, ravi] = [idOf("Main bank"), idOf("Other bank"), idOf("Ravi")]

/** Few amounts and near days, so that they often meet. */
const amount = fc.constantFrom(400_00, 1_000_00, 1_500_00, 2_600_00, 3_000_00)
const toRavi = fc.boolean()
/** One counts into safe to spend, and the other does not. */
const mine = fc.constantFrom(bank, bank, other)
const step = fc.oneof(
  fc.record({ do: fc.constant("plan" as const), amount, toRavi, mine, in: fc.nat(9) }),
  {
    weight: 3,
    arbitrary: fc.record({
      ...{ do: fc.constant("pay" as const), amount, toRavi, mine, isFor: fc.boolean() },
    }),
  },
  fc.record({ do: fc.constant("edit" as const), which: fc.nat(3), amount, isFor: fc.boolean() }),
  fc.record({ do: fc.constant("remove" as const), which: fc.nat(3) }),
  // To another day, and maybe to another amount or account.
  fc.record({
    ...{ do: fc.constant("move" as const), amount: fc.option(amount, { nil: null }), mine },
    in: fc.integer({ min: 1, max: 9 }),
  }),
  fc.record({ do: fc.constantFrom("undo" as const, "settle" as const) }),
  fc.record({ do: fc.constant("days" as const), days: fc.integer({ min: 1, max: 6 }) }),
)

const sides = (isToRavi: boolean, own = bank) => ({
  ...{ accountId: isToRavi ? own : ravi, toAccountId: isToRavi ? ravi : own },
})
const openIn = ({ accounts }: MoneySnapshot) =>
  accounts.find(({ account }) => account.id === ravi)?.balance ?? Number.NaN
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
      const paid = linked.reduce((sum, one) => sum + one.amount, 0)
      const said = settlements.find(({ itemId }) => itemId === item.id)
      if (said?.result === "paid") {
        // By time, or once all of it was paid: a part never ends it.
        expect(byTime.has(said.transactionId ?? "") || paid >= item.amount).toBe(true)
      }
      if (said !== undefined && said.result !== "reopened") return []
      return [{ item, rest: Math.max(0, item.amount - paid), isPaidPartly: linked.length > 0 }]
    })
}

/** All that pays back in one direction is what is left of it, but never more than is open. */
async function expectNoMoreThanOpen(app: MoneyApp) {
  const snapshot = await app.snapshot()
  const [open, left, rests] = [openIn(snapshot), leftIn(snapshot), await restIn(app)]
  for (const way of [1, -1]) {
    const plans = rests.filter(({ item }) => (item.toAccountId === ravi ? 1 : -1) === way)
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

async function goOn(app: MoneyApp, days: number) {
  app.clock.today = addDays(app.clock.today, days)
  app.clock.now += days * 86_400_000
  const before = openIn(await app.snapshot())
  const waiting = (await restIn(app)).filter(({ isPaidPartly }) => isPaidPartly)
  const known = (await app.rows("transactions")).length
  await app.assumeBills()
  // Nobody has said that the rest of one went out.
  const taken = (await app.rows("transactions")).slice(known)
  expect(taken.filter(({ itemId }) => waiting.some(({ item }) => item.id === itemId))).toEqual([])
  // One night after the other, and of one night first what is paid whatever is open.
  const items = await app.rows("items")
  const planOf = (id: string | null) => items.find((item) => item.id === id)?.paysBack ?? 0
  const inOrder = taken.toSorted((one, other) => {
    const byDay = one.date.localeCompare(other.date)
    return byDay || Number(planOf(one.itemId) > 0) - Number(planOf(other.itemId) > 0)
  })
  let open = before
  for (const { itemId, amount: paid } of inOrder) {
    if (planOf(itemId) > 0) expect(paid).toBeLessThanOrEqual(-open)
    open += paid
  }
}

/** Stores an entry as the form does, with one answer to every question, and holds both together. */
async function save(app: MoneyApp, input: EntryInput, before: StoredEntry | null, isFor: boolean) {
  const home = await app.home()
  const { snapshot } = home
  const after = entryFrom(input, before, knownFrom(snapshot))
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
  expect(openIn(said)).toBe(openIn(now))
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
    open: fc.constantFrom(-3_000_00, 0, 3_000_00),
    planned: fc.option(fc.integer({ min: 0, max: 8 }), { nil: null }),
  })

  await fc.assert(
    fc.property(
      opening,
      fc.array(step, { minLength: 2, maxLength: 9 }),
      async ({ open, planned }, steps) => {
        const app = await openMoney({
          accountTypes: startTypes,
          accounts: [
            accountRow("Main bank"),
            accountRow("Other bank", { position: 1, counts: false }),
            personRow("Ravi"),
          ],
          balanceChecks: [
            checkRow("Main bank", 60_000_00),
            checkRow("Other bank", 60_000_00),
            checkRow("Ravi", open),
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
          const before = await app.snapshot()
          if (one.do === "plan") {
            const startsOn = addDays(app.clock.today, one.in + 1)
            const plan = itemRow("Back", {
              ...({ entryKind: "move", label: "move", ...sides(one.toRavi, one.mine) } as const),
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
                    ...{ id: newId(), version: 0, kind: "move", ...sides(one.toRavi, one.mine) },
                    ...{ amount: one.amount, date: app.clock.today, note: "", categoryId: null },
                    ...{ beforeCheck: false, toBeforeCheck: false },
                  }
                : {
                    ...{ id: last?.id ?? "", version: last?.version ?? 0, kind: "move" },
                    ...{
                      accountId: last?.accountId ?? "",
                      toAccountId: last?.toAccountId ?? null,
                    },
                    ...{ amount: one.amount, date: last?.date ?? today, note: last?.note ?? "" },
                    ...{ categoryId: null, beforeCheck: false, toBeforeCheck: false },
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
            expect(row?.itemId ?? null).toBe(known?.itemId ?? (isMatched ? row?.itemId : null))
          } else if (one.do === "remove" && last !== undefined) {
            const { id, version, itemId } = last
            const { changeId } = await app.removeEntry({ id, version, bill: "reopened" })
            done.push(changeId)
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
            const isToRavi = row.toAccountId === ravi
            const form = { ...formOf(row, startsOn), ...sides(isToRavi, one.mine) }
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
            const way = due.item.toAccountId === ravi ? 1 : -1
            expect(openIn(await app.snapshot())).toBe(openIn(before) + way * due.item.amount)
            count("settle")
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
        }
      },
    ),
    { numRuns: Math.ceil(cases / 4) },
  )
  await annotate(JSON.stringify(Object.fromEntries(seen)))
  const often = [
    ...["pays back", "lends more", "pay", "edit", "matched", "something else", "a part"],
    ...["less after all", "remove", "remove what paid it", "move", "undo", "settle", "days"],
  ]
  expect(often.filter((what) => !seen.has(what))).toEqual([])
})
