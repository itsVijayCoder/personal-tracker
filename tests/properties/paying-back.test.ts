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
const [bank, ravi] = [idOf("Main bank"), idOf("Ravi")]

/** Few amounts and near days, so that they often meet. */
const amount = fc.constantFrom(400_00, 1_000_00, 1_500_00, 2_600_00, 3_000_00)
const toRavi = fc.boolean()
const step = fc.oneof(
  fc.record({ do: fc.constant("plan" as const), amount, toRavi, in: fc.nat(9) }),
  {
    weight: 3,
    arbitrary: fc.record({ do: fc.constant("pay" as const), amount, toRavi, isFor: fc.boolean() }),
  },
  fc.record({ do: fc.constant("edit" as const), amount, isFor: fc.boolean() }),
  fc.record({ do: fc.constantFrom("remove" as const, "undo" as const, "settle" as const) }),
  fc.record({ do: fc.constant("days" as const), days: fc.integer({ min: 1, max: 6 }) }),
)

const sides = (isToRavi: boolean) => ({
  ...{ accountId: isToRavi ? bank : ravi, toAccountId: isToRavi ? ravi : bank },
})
const openIn = ({ accounts }: MoneySnapshot) =>
  accounts.find(({ account }) => account.id === ravi)?.balance ?? Number.NaN
const comingIn = ({ items, today: now }: MoneySnapshot) =>
  items
    .filter((state) => stillHappens(state, now))
    .map(({ item }) => [item.id, item.amount, item.paysBack])

/** All that pays back in one direction is all that was planned, but never more than is open. */
function expectNoMoreThanOpen(snapshot: MoneySnapshot) {
  const open = openIn(snapshot)
  for (const way of [1, -1]) {
    const plans = snapshot.items.filter(({ item, settlements }) => {
      const isDone = settlements.some(({ result }) => result !== "reopened")
      return item.paysBack !== null && !isDone && (item.toAccountId === ravi ? 1 : -1) === way
    })
    const sum = (of: "amount" | "paysBack") =>
      plans.reduce((all, { item }) => all + (item[of] ?? 0), 0)
    expect(sum("amount")).toBe(Math.min(sum("paysBack"), Math.max(0, -open * way)))
  }
}

async function goOn(app: MoneyApp, days: number) {
  app.clock.today = addDays(app.clock.today, days)
  app.clock.now += days * 86_400_000
  await app.assumeBills()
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
          accounts: [accountRow("Main bank"), personRow("Ravi")],
          balanceChecks: [checkRow("Main bank", 60_000_00), checkRow("Ravi", open)],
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
          const last = (await app.rows("transactions")).at(-1)
          const before = await app.snapshot()
          if (one.do === "plan") {
            const startsOn = addDays(app.clock.today, one.in + 1)
            const plan = itemRow("Back", {
              ...({ entryKind: "move", label: "move", ...sides(one.toRavi) } as const),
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
                    ...{ id: newId(), version: 0, kind: "move", ...sides(one.toRavi) },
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
            count("a part", isMatched && row?.itemId === null)
            count("less after all", known?.itemId != null && row?.itemId === null)
          } else if (one.do === "remove" && last !== undefined && last.itemId === null) {
            const { changeId } = await app.removeEntry({ id: last.id, version: last.version })
            done.push(changeId)
            count("remove")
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
          expectNoMoreThanOpen(await app.snapshot())
        }
      },
    ),
    { numRuns: Math.ceil(cases / 4) },
  )
  await annotate(JSON.stringify(Object.fromEntries(seen)))
  const often = [
    ...["pays back", "lends more", "pay", "edit", "matched", "something else", "a part"],
    ...["less after all", "remove", "undo", "settle", "days"],
  ]
  expect(often.filter((what) => !seen.has(what))).toEqual([])
})
