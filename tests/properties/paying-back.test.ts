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
  type ItemInput,
  knownFrom,
  type MoneySnapshot,
  payingBack,
  repeatingIn,
  safeToSpend,
  settledDays,
  stillHappens,
  type StoredItem,
  withItem,
} from "../../src/modules/timeline/domain"
import { addDays, type DateKey } from "../../src/shared/date"
import { AppError } from "../../src/shared/errors"
import { newId } from "../../src/shared/id"
import { accountRow, categoryOf, checkRow, formOf, idOf, itemRow } from "../fixtures/lists"
import { personRow, startCategories, startTypes } from "../fixtures/lists"
import { settingsRow } from "../fixtures/settings"
import { screensAgree } from "../goals/agree"
import { checkFor, expectedOn, rowsFor } from "../helpers/check-balance"
import { expectTooLate } from "../helpers/too-late"
import { type MoneyApp, openMoney } from "../memory/money-app"
import { cases, time } from "./check-rows"
import { PlainBooks } from "./plain-repayments"

/*
 * Anything between somebody and two friends, with what is planned to pay it back, also from a second
 * device that shows what was there before. After every step the screen, the server and books that are
 * kept by hand say the same, and a preview says what is stored then.
 */

const today: DateKey = "2026-12-25"
const [bank, other] = [idOf("Main bank"), idOf("Other bank")]
const [ravi, meena] = [idOf("Ravi"), idOf("Meena")]
const people = [ravi, meena]

/** Few amounts and near days, so that they often meet. */
const amount = fc.constantFrom(400_00, 1_000_00, 1_500_00, 2_600_00, 3_000_00)
const maybe = <T>(one: fc.Arbitrary<T>) => fc.option(one, { nil: null })
const rarely = <T>(one: fc.Arbitrary<T>) => fc.option(one, { nil: null, freq: 1 })
/** To them, or from them. */
const isTo = fc.boolean()
/** The way that brings what is open to nothing, most of the time. */
const isBack = fc.constantFrom(true, true, true, true, false)
const who = fc.constantFrom(ravi, ravi, ravi, meena)
/** One counts into safe to spend, and the other does not. */
const mine = fc.constantFrom(bank, bank, other)
const which = fc.nat(3)
/** From a screen that was read before the last thing happened. */
const isOld = fc.constantFrom(false, false, true)
const days = fc.oneof(
  { weight: 8, arbitrary: fc.integer({ min: 1, max: 6 }) },
  { weight: 1, arbitrary: fc.constantFrom(70, 400) },
)
const as = <const T>(what: T) => fc.constant(what)
const plan = fc.record({ do: as("plan"), amount, isBack, who, mine, in: fc.nat(6) })
const pay = fc.record({ do: as("pay"), amount, isBack, who, mine, isFor: fc.boolean() })
/** All that is open, or what is left of a plan, as the app filled it in. */
const fill = fc.record({ do: as("fill"), who, which, isAll: fc.boolean(), isOld })
/** It repeats, or does not any more, and nothing else. */
const repeat = fc.record({
  ...{ do: as("change"), which, isOld: as(false), mine: as(null), amount: as(null) },
  ...{ in: maybe(fc.nat(9)), who: as(null), isTurned: as(false), repeats: as("other") },
  isByFriend: as(false),
})
const step = fc.oneof(
  { weight: 5, arbitrary: plan },
  { weight: 1, arbitrary: fc.record({ do: as("lend"), amount, isTo, who, in: fc.nat(6) }) },
  { weight: 7, arbitrary: pay },
  { weight: 4, arbitrary: fill },
  /** All that is open, as the app filled it in, for a day to come. */
  { weight: 2, arbitrary: fc.record({ do: as("fill ahead"), who, in: fc.nat(6), isOld }) },
  /** An amount, or somebody else, or another account of mine. */
  {
    weight: 5,
    arbitrary: fc.record({
      ...{ do: as("edit"), which, amount: maybe(amount) },
      to: maybe(fc.constantFrom(ravi, meena, bank, other)),
    }),
  },
  /** Only another amount of what was paid last, so that a plan gets some of it back. */
  {
    weight: 3,
    arbitrary: fc.record({ do: as("edit"), which: as(0), amount, to: as(null) }),
  },
  { weight: 2, arbitrary: fc.record({ do: as("remove"), which }) },
  /** Another day, account, amount, person or direction, or it repeats, or does not any more. */
  {
    weight: 9,
    arbitrary: fc.record({
      ...{ do: as("change"), which, isOld, mine: maybe(mine), amount: rarely(amount) },
      ...{ in: maybe(fc.nat(9)), who: rarely(who), isTurned: fc.constantFrom(false, false, true) },
      repeats: fc.constantFrom(null, null, true, false, false),
      isByFriend: fc.constantFrom(false, false, false, false, true),
    }),
  },
  { weight: 3, arbitrary: repeat },
  { weight: 2, arbitrary: fc.record({ do: as("skip"), which }) },
  { weight: 4, arbitrary: fc.record({ do: as("undo"), back: fc.constantFrom(0, 0, 0, 1, 2) }) },
  { weight: 1, arbitrary: fc.record({ do: as("even"), who }) },
  /** The real figure of the bank, with one answer to all that is asked. */
  {
    weight: 1,
    arbitrary: fc.record({ do: as("check"), off: amount, isMore: isTo, isPaid: fc.boolean() }),
  },
  { weight: 4, arbitrary: fc.record({ do: as("days"), days }) },
)

/** What seldom comes by chance: a part is paid, and then an old screen is used, or it repeats twice. */
const oldChange = fc.record({
  ...{ do: as("change"), which, isOld: as(true), mine: as(null), amount: as(null) },
  ...{ in: maybe(fc.nat(9)), who: as(null), isTurned: as(true), repeats: as(null) },
  isByFriend: as(false),
})
const again = { do: "change", isOld: false, mine: null, amount: null, who: null } as const
/** The first of two plans is paid in part, and then it goes to a day after the other one. */
const movedBehind = fc.record({ who, mine, isFor: fc.boolean() }).map(({ isFor, ...own }) => [
  { do: "plan" as const, ...own, amount: 1_000_00, isBack: true, in: 0 },
  { do: "plan" as const, ...own, amount: 1_000_00, isBack: true, in: 3 },
  { do: "pay" as const, ...own, amount: 400_00, isBack: true, isFor },
  { ...again, which: 1, in: 9, isTurned: false, repeats: null, isByFriend: false },
])
/** A plan repeats, one day of that is paid early, and it is a plan and repeats once more. */
const paidEarly = fc.record({ who, mine, amount }).map((own) => [
  { do: "plan" as const, ...own, isBack: true, in: 0 },
  { ...again, which: 0, in: 0, isTurned: false, repeats: "other" as const, isByFriend: false },
  { do: "pay" as const, ...own, isBack: true, isFor: true },
  { ...again, which: 0, in: 7, isTurned: false, repeats: "other" as const, isByFriend: false },
  { ...again, which: 0, in: 0, isTurned: false, repeats: "other" as const, isByFriend: false },
])
const steps = fc
  .array(
    fc.oneof(
      { weight: 12, arbitrary: fc.tuple(step) },
      { weight: 1, arbitrary: fc.tuple(pay, oldChange) },
      {
        weight: 1,
        arbitrary: fc.tuple(
          pay,
          fill.map((one) => ({ ...one, isOld: true })),
        ),
      },
      { weight: 1, arbitrary: fc.tuple(repeat, repeat) },
      { weight: 1, arbitrary: movedBehind },
      { weight: 1, arbitrary: paidEarly },
    ),
    { minLength: 3, maxLength: 12 },
  )
  .map((all) => all.flat())

interface Sides {
  accountId: string
  toAccountId: string | null
}
const sides = (isOut: boolean, own = bank, person = ravi) => ({
  ...{ accountId: isOut ? own : person, toAccountId: isOut ? person : own },
})
/** What an entry does to what is open with each friend, told once more by hand. */
function changesOf({ kind, accountId, toAccountId, amount: by }: StoredEntry) {
  const all: [string, number][] = [[accountId, kind === "in" || kind === "back" ? by : -by]]
  if (toAccountId !== null) all.push([toAccountId, by])
  return new Map(all.filter(([id]) => people.includes(id)))
}
const openIn = ({ accounts }: MoneySnapshot): ReadonlyMap<string, number> =>
  new Map(
    accounts.flatMap(({ account, balance }) =>
      people.includes(account.id) ? [[account.id, balance] as const] : [],
    ),
  )
const openWith = (snapshot: MoneySnapshot, person: string) => openIn(snapshot).get(person) ?? 0
/** What is still to come of each plan. */
const leftIn = ({ items, today: now }: MoneySnapshot): ReadonlyMap<string, number> =>
  new Map(
    items
      .filter((state) => state.item.since !== null && stillHappens(state, now))
      .map(({ item }) => [item.id, item.amount]),
  )
const sorted = (all: ReadonlyMap<string, number>) =>
  [...all].sort(([one], [two]) => (one < two ? -1 : 1))
const comingIn = ({ items, today: now }: MoneySnapshot) =>
  items
    .filter((state) => stillHappens(state, now))
    .map(({ item }) => `${item.id} ${item.startsOn} ${String(item.amount)}`)
    .sort()

/** What the screen said is what is there now. */
function expectSame(said: MoneySnapshot, now: MoneySnapshot, what: string) {
  expect(sorted(openIn(said)), `${what}: open`).toEqual(sorted(openIn(now)))
  expect(comingIn(said), `${what}: to come`).toEqual(comingIn(now))
  expect(safeToSpend(said), `${what}: safe`).toEqual(safeToSpend(now))
}

/** The app with the books beside it. */
class Story {
  readonly books = new PlainBooks()
  private known = new Map<string, StoredEntry>()
  private readonly done: {
    changeId: string
    revision: number
    at: number
    turns: ReturnType<PlainBooks["next"]>
  }[] = []
  /** What a second device still shows. */
  before: MoneySnapshot | null = null

  constructor(readonly app: MoneyApp) {}

  /** What is stored of entries goes into the books. */
  private async copy(isWritten: boolean) {
    const now = new Map((await this.app.rows("transactions")).map((row) => [row.id, row]))
    if (isWritten) {
      for (const [id, row] of now) {
        if (this.known.get(id)?.version !== row.version) this.books.payment(id, changesOf(row))
      }
      for (const id of this.known.keys()) if (!now.has(id)) this.books.payment(id, new Map())
    }
    this.known = now
  }

  /** Does something, and says whether it was stored. `write` is what the books say of it then. */
  async act(
    run: () => Promise<{ changeId: string | null }>,
    write?: () => void | Promise<void>,
  ): Promise<boolean> {
    this.books.next()
    const answer = await run().catch((error: unknown) => {
      if (error instanceof AppError) return null
      throw error
    })
    if (answer?.changeId == null) return answer !== null
    await write?.()
    await this.copy(true)
    const revision = await this.app.revision()
    const at = this.app.clock.now
    this.done.push({ changeId: answer.changeId, revision, at, turns: this.books.next() })
    return true
  }

  async undo(back: number): Promise<boolean> {
    const one = this.done.at(-1 - back)
    if (one === undefined) return false
    const isOld = this.app.clock.now - one.at >= 86_400_000
    if (isOld || one.revision !== (await this.app.revision())) {
      await expectTooLate(this.app, one)
      return false
    }
    await this.app.undo(one)
    this.done.splice(this.done.indexOf(one), 1)
    this.books.takeBack(one.turns)
    await this.copy(false)
    return true
  }

  /** Whether it paid a day of something else that is not among the facts any more. */
  async isOfOldBill({ id, itemId, date }: StoredEntry) {
    if (itemId === null) return false
    const rows = await this.app.rows("settlements")
    const due = rows.find(({ transactionId }) => transactionId === id)?.date ?? date
    return due <= addDays(this.app.clock.today, -settledDays)
  }

  /** A night, or many. The job runs until it has nothing left to do. */
  async sleep(nights: number) {
    this.app.clock.today = addDays(this.app.clock.today, nights)
    this.app.clock.now += nights * 86_400_000
    for (;;) {
      this.books.next()
      const { settled } = await this.app.assumeBills()
      await this.copy(true)
      if (settled === 0) break
      this.app.clock.now += 1000
    }
    // The job puts away what was paid back long ago.
    this.books.next()
    const left = this.books.left(openIn(await this.app.snapshot()))
    const yearAgo = addDays(this.app.clock.today, -365)
    for (const { id } of await this.app.rows("items")) {
      const day = this.books.dayOf(id)
      if (day !== undefined && day < yearAgo && !left.has(id)) this.books.end(id)
    }
  }

  /** The screen, the server and the books. Gives what is there now. */
  async expectAgreed() {
    const { app, books } = this
    const [snapshot, rows] = [await app.snapshot(), await app.rows("items")]
    expect(sorted(leftIn(snapshot)), "what is left of each plan").toEqual(
      sorted(books.left(openIn(snapshot))),
    )
    const plans = rows.filter(({ since, status }) => since !== null && status === "active")
    for (const { id, startsOn } of plans) expect(startsOn).toBe(books.dayOf(id))
    expect(rows.filter(({ id }) => books.has(id)).map(({ id }) => id)).toEqual(
      plans.map(({ id }) => id),
    )
    // Nothing is said of a date of a plan.
    const settled = snapshot.items.filter((state) => state.settlements.length > 0)
    expect(settled.filter(({ item }) => item.since !== null)).toEqual([])
    await screensAgree(app, 1)
    const home = await app.home()
    expectSame(home.snapshot, snapshot, "Home")
    findCards(home, String)
    const listed = new Set(repeatingIn(snapshot).map(({ item }) => item.id))
    for (const id of leftIn(snapshot).keys()) expect(listed).toContain(id)
    return { snapshot, home }
  }
}

const isMade = ({ since, rule, toAccountId, accountId }: StoredItem) =>
  since !== null ||
  (rule.repeats === "week" && (people.includes(accountId) || people.includes(toAccountId ?? "")))

/** The most that can be planned to bring this to nothing, or null when it does something else. */
function mostFor(story: Story, snapshot: MoneySnapshot, form: ItemInput): number | null {
  const own = people.filter((id) => id === form.accountId || id === form.toAccountId)
  const [person] = own
  if (own.length !== 1 || person === undefined || form.rule.repeats !== "once") return null
  const way = form.toAccountId === person ? 1 : -1
  const open = -openWith(snapshot, person) * way
  if (open <= 0) return null
  const planned = [...story.books.left(openIn(snapshot))].filter(([id]) => {
    const item = snapshot.items.find((state) => state.item.id === id)?.item
    return id !== form.id && (item?.accountId === person || item?.toAccountId === person)
  })
  return open - planned.reduce((sum, [, left]) => sum + left, 0)
}

const promiseOf = (form: ItemInput, amount: number) => {
  const person = people.find((id) => id === form.accountId || id === form.toAccountId) ?? ""
  const way = form.toAccountId === person ? (1 as const) : (-1 as const)
  return { itemId: form.id, person, way, day: form.startsOn, amount }
}

it("what is planned to pay somebody back is what the books say", time, async ({ annotate }) => {
  const seen = new Map<string, number>()
  const count = (what: string, is = true) => is && seen.set(what, (seen.get(what) ?? 0) + 1)

  await fc.assert(
    fc.property(
      fc.constantFrom(-3_000_00, -3_000_00, 3_000_00, 0),
      plan,
      steps,
      async (open, first, others) => {
        const app = await openMoney({
          settings: [settingsRow({ trackingSince: "2026-12-10" })],
          accountTypes: startTypes,
          accounts: [
            ...[accountRow("Main bank"), accountRow("Other bank", { position: 1, counts: false })],
            ...[personRow("Ravi"), personRow("Meena")],
          ],
          balanceChecks: [
            ...[checkRow("Main bank", 60_000_00), checkRow("Other bank", 60_000_00)],
            ...[checkRow("Ravi", open), checkRow("Meena", -1_000_00)],
          ],
          categories: startCategories,
        })
        app.clock.today = today
        const story = new Story(app)
        const { books } = story
        let there = await story.expectAgreed()
        for (const one of [first, ...others]) {
          app.clock.now += 60_000
          const { snapshot: before, home } = there
          const shown = "isOld" in one && one.isOld ? (story.before ?? before) : before
          const entries = await app.rows("transactions")
          const last = "which" in one ? entries.at(-1 - one.which) : undefined
          const made = (await app.rows("items")).filter(
            (row) => isMade(row) && row.status === "active" && row.endsOn === null,
          )
          const row = "which" in one ? made.at(-1 - (one.which % 2)) : undefined

          if (one.do === "plan" || one.do === "lend") {
            const startsOn = addDays(before.today, one.in + 1)
            const own = one.do === "plan" ? one.mine : bank
            const isOut =
              one.do === "plan" ? one.isBack === openWith(before, one.who) < 0 : one.isTo
            const item = itemRow("Back", {
              ...({ entryKind: "move", label: "move", ...sides(isOut, own, one.who) } as const),
              ...({
                rule: { repeats: "once" },
                startsOn,
                amount: one.amount,
                since: null,
              } as const),
            })
            const form = { ...formOf(item, startsOn), id: newId(), version: 0 }
            const entry: EntryInput = {
              ...{ id: form.id, version: 0, kind: "move", ...sides(!isOut, own, one.who) },
              ...{ amount: one.amount, date: before.today, note: "", categoryId: null },
              ...{ beforeCheck: false, toBeforeCheck: false },
            }
            const typed = entryFrom(entry, null, knownFrom(before))
            const change = { before: null, after: typed, match: null, paysBill: undefined }
            if (one.do === "lend" && doubtsAbout(typed, { before: null }, before).length > 0)
              continue
            const then =
              one.do === "plan" ? before : homeAfter(home, change, await app.lists()).snapshot
            const most = mostFor(story, then, form)
            const said = withItem(then, {
              ...item,
              id: form.id,
              seriesId: form.id,
              name: form.name,
            })
            const isStored = await story.act(
              () => app.saveItem(one.do === "plan" ? form : { ...form, entry }),
              () => {
                if (most !== null) books.promise(promiseOf(form, one.amount))
              },
            )
            // Of what was lent nothing comes back when it only paid what was open.
            expect(isStored, `planned ${String(one.amount)} of ${String(most)}`).toBe(
              most === null ? one.do === "plan" : one.amount <= most,
            )
            if (isStored) expectSame(said, await app.snapshot(), "a plan")
            if (most === null) count(isStored ? "lends more" : "nothing comes back")
            else count(isStored ? "plan" : "too much")
            count("lend and plan", one.do === "lend" && isStored && most !== null)
          } else if (one.do === "fill ahead") {
            const filled = fillFrom(shown, { who: one.who, which: 0, isAll: true })
            if (filled === null) continue
            const { fills, ...said } = filled
            const startsOn = addDays(before.today, one.in + 1)
            const item = itemRow("Back", {
              ...({
                entryKind: "move",
                label: "move",
                ...said,
                rule: { repeats: "once" },
              } as const),
              ...{ startsOn, since: null },
            })
            const form = { ...formOf(item, startsOn), id: newId(), version: 0 }
            const most = mostFor(story, before, form)
            const isStored = await story.act(
              () => app.saveItem({ ...form, fills }),
              () => {
                books.promise(promiseOf(form, said.amount))
              },
            )
            const isAsShown =
              -openWith(before, fills) === (said.toAccountId === fills ? 1 : -1) * said.amount
            expect(isStored, "a day for all of it").toBe(isAsShown && said.amount === most)
            count(isStored ? "all of it ahead" : "not all of it any more")
          } else if (one.do === "pay" || one.do === "fill" || one.do === "edit") {
            const known = one.do === "edit" ? (last ?? null) : null
            if (one.do === "edit" && known === null) continue
            if (known !== null && (await story.isOfOldBill(known))) continue
            const filled = one.do === "fill" ? fillFrom(shown, one) : null
            if (one.do === "fill" && filled === null) continue
            const turnsTo = one.do === "edit" && known?.kind === "move" ? one.to : null
            const goesTo =
              turnsTo === null || turnsTo === known?.accountId ? known?.toAccountId : turnsTo
            const input: EntryInput = {
              ...{ id: known?.id ?? newId(), version: known?.version ?? 0 },
              ...{ kind: known?.kind ?? "move", date: known?.date ?? before.today },
              ...(known !== null
                ? { accountId: known.accountId, toAccountId: goesTo ?? null }
                : one.do === "pay"
                  ? sides(one.isBack === openWith(before, one.who) < 0, one.mine, one.who)
                  : { accountId: bank, toAccountId: null }),
              ...{ amount: ("amount" in one ? one.amount : null) ?? known?.amount ?? 0 },
              ...{ note: known?.note ?? "", categoryId: known?.categoryId ?? null },
              beforeCheck: known?.beforeCheck ?? false,
              toBeforeCheck: known?.toBeforeCheck ?? false,
              ...filled,
            }
            const typed = entryFrom(input, known, knownFrom(before))
            const isTheSame =
              known !== null && paysTheSame(known, typed, (id) => people.includes(id))
            const after = { ...typed, itemId: isTheSame ? typed.itemId : null }
            const isFor = one.do === "pay" && one.isFor
            const match = isFor ? (matchesOf(after, known, before)[0] ?? null) : null
            const doubts = doubtsAbout(after, { before: known }, before)
            for (const { item } of doubts) expect(item.since, "a plan is no match").toBeNull()
            const entry = {
              ...input,
              ...(match === null && doubts.length > 0 && { notFor: doubts.map(({ id }) => id) }),
              ...(known !== null && !isTheSame && { bill: "reopened" as const }),
            }
            const change = { before: known, after, match, paysBill: undefined }
            const said = homeAfter(home, change, await app.lists()).snapshot
            const isStored = await story.act(() =>
              match === null
                ? app.saveEntry(entry)
                : app.settle({ itemId: match.id, date: match.due, result: "paid", entry }),
            )
            const now = await app.snapshot()
            if (one.do === "fill") {
              const isAsShown = isAll(before, input)
              expect(isStored, "an amount that nobody typed").toBe(isAsShown)
              count(isStored ? "filled" : "something else is left")
              // Nobody's sign turns round without an amount that somebody typed.
              for (const id of people) {
                const [was, is] = [openWith(before, id), openWith(now, id)]
                if (isStored) expect(Math.sign(was) * Math.sign(is)).toBeGreaterThanOrEqual(0)
              }
            } else {
              expect(isStored).toBe(true)
              count(one.do)
            }
            if (isStored) expectSame(said, now, "an entry")
            const isLess = known !== null && input.amount < known.amount
            count(
              "less after all",
              isLess && sorted(leftIn(now)).join() !== sorted(leftIn(before)).join(),
            )
            count("somebody else after all", turnsTo !== null && isStored)
            count("a part", leftIn(before).size > 0 && isPart(before, now))
          } else if (one.do === "remove") {
            if (last === undefined) continue
            const { id, version } = last
            const isBill = last.itemId !== null
            if (await story.isOfOldBill(last)) continue
            const change = { before: last, after: null, match: null, paysBill: undefined }
            const said = homeAfter(home, change, await app.lists()).snapshot
            const isStored = await story.act(() =>
              app.removeEntry({ id, version, ...(isBill && { bill: "reopened" as const }) }),
            )
            expect(isStored).toBe(true)
            expectSame(said, await app.snapshot(), "nothing any more")
            count("remove")
          } else if (one.do === "change") {
            const about = shown.items.find((state) => state.item.id === row?.id)?.item
            const isShown = repeatingIn(shown).some(({ item }) => item.id === about?.id)
            if (row === undefined || about === undefined || !isShown) continue
            const isPlan = row.since !== null
            const isNow = row.rule.repeats === "once"
            const isOnce =
              one.repeats === null ? isNow : one.repeats === "other" ? !isNow : !one.repeats
            const person = people.find((id) => id === about.accountId || id === about.toAccountId)
            const isOut = (about.toAccountId === person) !== one.isTurned
            const own =
              isOut === (about.toAccountId === person) ? about.accountId : about.toAccountId
            const other = people.find((id) => id !== (one.who ?? person)) ?? meena
            const mineNow = one.isByFriend
              ? other
              : (one.mine ?? (people.includes(own ?? "") ? bank : (own ?? bank)))
            // What waits keeps its day, unless somebody chooses another one.
            const startsOn =
              one.in !== null
                ? addDays(before.today, one.in)
                : isPlan
                  ? about.startsOn
                  : (repeatingIn(shown).find(({ item }) => item.id === about.id)?.changesOn ?? null)
            if (startsOn === null || (!isPlan && !isOnce)) continue
            const form: ItemInput = {
              ...{
                ...formOf({ ...row, ...about }, startsOn),
                version: shown.details[row.id]?.version ?? 0,
              },
              ...sides(isOut, mineNow, one.who ?? person),
              rule: isOnce ? { repeats: "once" } : { repeats: "week", every: 1 },
              ...(one.amount !== null && { amount: one.amount }),
            }
            if (one.amount === null) {
              delete form.amount
              form.shown = about.amount
            }
            const left = isPlan ? (leftIn(before).get(row.id) ?? 0) : row.amount
            const wanted = one.amount ?? left
            const most = mostFor(story, before, form)
            const isKept =
              isPlan &&
              isOnce &&
              wanted === left &&
              !one.isByFriend &&
              promiseOf(form, 0).person === person &&
              promiseOf(form, 0).way === (row.toAccountId === person ? 1 : -1)
            const isStale = form.version !== row.version
            // It repeated once, and a day from then on was paid already. That one would be there twice.
            const parts = (await app.rows("items")).filter((it) => it.seriesId === row.seriesId)
            const isTwice =
              most === null &&
              (await app.rows("settlements")).some(
                ({ itemId, date, result }) =>
                  result !== "reopened" &&
                  date >= startsOn &&
                  parts.some(({ id }) => id === itemId),
              )
            const isStored = await story.act(
              () => app.saveItem(form),
              async () => {
                // What repeated has a past, so another row can take its place. What was paid of a plan
                // can stay on its day, and the rest goes to another one.
                const plans = (await app.rows("items")).filter(({ since }) => since !== null)
                const begun = plans.find(({ id, status }) => status === "active" && !books.has(id))
                if (isKept) {
                  books.toDay(row.id, startsOn, begun?.id)
                  count("a part stays", begun !== undefined)
                } else if (most === null) books.end(row.id)
                else {
                  books.promise({ ...promiseOf(form, wanted), itemId: begun?.id ?? row.id })
                }
              },
            )
            if (!isStale) {
              const isRight = isKept || most === null || wanted <= most
              const isLate = startsOn < before.today && most === null
              const isOther = !isKept && one.amount === null && about.amount !== left
              if (isPlan)
                expect(isStored).toBe(left > 0 && isRight && !isLate && !isOther && !isTwice)
              count("paid already", isPlan && isTwice)
              count("said anew from an old screen", isPlan && isOther)
            }
            count(isStored ? (isKept ? "move" : "say anew") : "not changed")
            if (isStored && isPlan && one.isByFriend) {
              const now = (await app.rows("items")).find(({ id }) => id === row.id)
              expect(now).toMatchObject({ since: null, amount: wanted, status: "active" })
              count("a friend pays it")
            }
            count("it repeats", isStored && isPlan && !isOnce)
            count("it does not repeat", isStored && !isPlan && most !== null)
          } else if (one.do === "skip") {
            if (row === undefined || row.since === null) continue
            const { id, version } = row
            expect(
              await story.act(
                () => app.endItem({ id, version }),
                () => {
                  books.end(id)
                },
              ),
            ).toBe(true)
            expect(leftIn(await app.snapshot()).get(id)).toBeUndefined()
            count("skip")
          } else if (one.do === "undo") {
            count("undo", await story.undo(one.back))
          } else if (one.do === "even") {
            const { who: personId } = one
            const balance = openWith(before, personId)
            if (balance === 0) continue
            const planned = payingBack(before, { id: personId, balance })
            const isStored = await story.act(() =>
              app.settlePerson({
                ...{ id: newId(), personId, balance },
                categoryId: categoryOf(balance > 0 ? "Other" : "Other income").id,
                ends: planned.map(({ item, due }) => ({
                  ...{ itemId: item.id, due, amount: item.amount },
                })),
              }),
            )
            expect(isStored).toBe(true)
            const now = await app.snapshot()
            expect(openWith(now, personId)).toBe(0)
            for (const { item } of planned) expect(leftIn(now).get(item.id)).toBeUndefined()
            count("even")
          } else if (one.do === "check") {
            const figure = expectedOn(before, bank) + (one.isMore ? 1 : -1) * one.off
            const names = rowsFor(before, bank, figure).map(
              ({ name }) => [name, one.isPaid] as const,
            )
            const about = { accountId: bank, amount: figure }
            const input = checkFor(before, about, { answers: Object.fromEntries(names) })
            const said = afterCheck(before, input, { now: app.clock.now, idFor: () => newId() })
            if (typeof said === "string") throw new Error(said)
            expect(await story.act(() => app.checkBalance(input))).toBe(true)
            expectSame(said.snapshot, await app.snapshot(), "a check")
            count("check")
          } else {
            const isOnlyPlans = before.items.every(({ item }) => item.since !== null)
            await story.sleep(one.days)
            const now = await app.snapshot()
            // Time pays nothing of a plan, so the morning says what the evening said.
            if (isOnlyPlans && one.days < 30) {
              expect(safeToSpend(now).raw).toBe(safeToSpend(before).raw)
              expect(sorted(leftIn(now))).toEqual(sorted(leftIn(before)))
              count("same in the morning", leftIn(now).size > 0)
            }
            count(one.days === 400 ? "a long time" : "days")
          }
          story.before = before
          there = await story.expectAgreed()
        }
      },
    ),
    { numRuns: Math.ceil(cases / 5) },
  )
  await annotate(JSON.stringify(Object.fromEntries(seen)))
  const often = [
    ...["plan", "too much", "lends more", "lend and plan", "pay", "a part", "filled"],
    ...["nothing comes back", "paid already"],
    ...["something else is left", "edit", "less after all", "somebody else after all", "remove"],
    ...["move", "say anew", "not changed", "it repeats", "it does not repeat", "skip", "undo"],
    ...["even", "check", "days", "a long time", "same in the morning"],
    ...["a friend pays it", "all of it ahead", "not all of it any more"],
    ...["said anew from an old screen", "a part stays"],
  ]
  expect(often.filter((what) => !seen.has(what))).toEqual([])
})

/** "Paid back" or "It is done" on a screen, with what it shows. */
function fillFrom(
  shown: MoneySnapshot,
  { who: person, which: nth, isAll: isWhole }: { who: string; which: number; isAll: boolean },
): (Sides & { amount: number; fills: string }) | null {
  if (isWhole) {
    const balance = openWith(shown, person)
    if (balance === 0) return null
    return { ...sides(balance < 0, bank, person), amount: Math.abs(balance), fills: person }
  }
  const plans = [...leftIn(shown)]
  const [id = "", amount = 0] = plans[nth % Math.max(1, plans.length)] ?? []
  const item = shown.items.find((state) => state.item.id === id)?.item
  if (item === undefined) return null
  return { accountId: item.accountId, toAccountId: item.toAccountId, amount, fills: id }
}

/** Whether an amount that was filled in is still all of what it stands for. */
function isAll(now: MoneySnapshot, entry: EntryInput): boolean {
  const { fills = "", accountId, amount } = entry
  if (people.includes(fills)) {
    return openWith(now, fills) + (accountId === fills ? -amount : amount) === 0
  }
  const item = now.items.find((state) => state.item.id === fills)?.item
  const person = people.find((id) => id === item?.accountId || id === item?.toAccountId)
  return (
    leftIn(now).get(fills) === amount &&
    (item?.accountId === person) === (accountId === person) &&
    (accountId === person || entry.toAccountId === person)
  )
}

/** Whether something of a plan was paid, and not all of it. */
function isPart(before: MoneySnapshot, now: MoneySnapshot): boolean {
  const left = leftIn(now)
  return [...leftIn(before)].some(([id, was]) => {
    const is = left.get(id) ?? 0
    return is > 0 && is < was
  })
}
