import { addDays, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import {
  type BalanceCheck,
  behaviourOf,
  changeOf,
  type CheckInput,
  type Entry,
  isGuess,
} from "@/modules/money/domain"
import {
  billPayment,
  cappedBy,
  heldBy,
  momentIn,
  type PassedDate,
  type PlannedRow,
  plannedRows,
  rowsShown,
  timePassed,
} from "./check-rows"
import { leftOfPlans, paymentsAfter, withPlans } from "./paying-back"
import type { ItemState } from "./item"
import { type MoneySnapshot, waitKey } from "./snapshot"
import { owedAfterToday, plannedUntil, sidesIn, takenBy } from "./movements"
import { isFromPerson, openOccurrences } from "./open"
import {
  paidDate,
  withBillReopened,
  withCheck,
  withEntry,
  withReopened,
  withSkipped,
} from "./with-entry"

/** What an answer stores, by the same means as anywhere else in the app. */
export type CheckAct =
  /** A date of an item, a bill or a withdrawal, that had happened. */
  | { do: "pay"; entry: Entry; settles: { itemId: string; date: DateKey } | null }
  | { do: "reopen-date"; itemId: string; date: DateKey }
  /** A payment of a loan on a day that is over, on which nothing was owed. */
  | { do: "skip-date"; itemId: string; date: DateKey }
  | { do: "reopen-bill"; cardId: string; statementDate: DateKey }
  /** What was assumed for a bill is a payment like any other from now on, of just that much. */
  | { do: "keep"; cardId: string; entry: Entry }

export interface CheckOutcome {
  acts: readonly CheckAct[]
  /** `gap` is what nobody could explain: above zero for more than the app thought. */
  check: BalanceCheck & { gap: Paise }
  /** Cash that was probably taken out, when it could explain what is missing. */
  withdrawal: { accountId: string; name: string; amount: Paise } | null
  /** The figures as they will be. */
  snapshot: MoneySnapshot
}

/** `changed` when the screen showed something else, `unanswered` when somebody has to say more. */
export type CheckProblem = "changed" | "unanswered"

type Asked = Omit<CheckInput, "id" | "date">

/** The rows of which somebody said something else than what the app believes. */
function answeredRows(
  shown: readonly PlannedRow[],
  answers: Asked["rows"],
): readonly { row: PlannedRow; beforeOther: boolean }[] | CheckProblem {
  const isKnown = answers.every(({ key, change, otherId, was }) =>
    shown.some(
      (row) =>
        row.key === key && row.change === change && row.otherId === otherId && row.happened === was,
    ),
  )
  if (!isKnown) return "changed"
  const answerTo = new Map(answers.map((answer) => [answer.key, answer]))
  if (shown.some(({ key, mustAnswer }) => mustAnswer && !answerTo.has(key))) return "unanswered"
  const others = shown.flatMap((row) => {
    const answer = answerTo.get(row.key)
    if (answer === undefined || answer.happened === row.happened) return []
    return [{ row, beforeOther: answer.beforeOther }]
  })
  if (others.some(({ row, beforeOther }) => (row.asksAbout === null) !== (beforeOther === null))) {
    return "changed"
  }
  return others.map(({ row, beforeOther }) => ({ row, beforeOther: beforeOther === true }))
}

/** An entry with what is said of the checks of its day. */
const held = (entry: Entry, isHeldBy: (accountId: string) => boolean): Entry => ({
  ...entry,
  beforeCheck: isHeldBy(entry.accountId),
  toBeforeCheck: entry.toAccountId !== null && isHeldBy(entry.toAccountId),
})

const guessFor = (
  { cards, assumed }: MoneySnapshot,
  { cardId, date }: { cardId: string; date: DateKey },
): Entry | undefined => {
  const facts = cards.find(({ accountId }) => accountId === cardId)
  return facts && assumed.find((entry) => entry.date === date && isGuess(entry, facts))
}

/** The facts once one of the answers is stored. */
function withAct(facts: MoneySnapshot, act: CheckAct): MoneySnapshot {
  switch (act.do) {
    case "pay":
      return withEntry(facts, {
        after: act.entry,
        ...(act.settles !== null && { due: act.settles.date }),
      })
    case "reopen-date":
      return withReopened(facts, act)
    case "skip-date":
      return withSkipped(facts, act)
    case "reopen-bill":
      return withBillReopened(facts, act)
    case "keep": {
      const { cardId, entry } = act
      return withEntry(facts, {
        before: guessFor(facts, { cardId, date: entry.date }),
        after: entry,
      })
    }
  }
}

type Naming = (key: string) => string

/** What time has settled, stored as if the job had just run. */
const settledBy = ({ itemId, due: date, entry, waits }: PassedDate, idFor: Naming): CheckAct =>
  waits
    ? { do: "reopen-date", itemId, date }
    : { do: "pay", settles: { itemId, date }, entry: { ...entry, id: idFor(entry.id) } }

/**
 * The dates of a loan that are over and still open. No figure counts on what a friend is to pay, so
 * nothing can bring that back, and it can stay open.
 */
function openTo(facts: MoneySnapshot, loanId: string) {
  const sides = sidesIn(facts)
  return facts.items
    .filter(({ item }) => item.toAccountId === loanId && !isFromPerson(item, sides))
    .flatMap((state) => {
      const { id: itemId, amount } = state.item
      return openOccurrences(state, facts.today, facts.today)
        .filter(({ due }) => due < facts.today)
        .map(({ due, reopened }) => ({ itemId, date: due, amount, reopened }))
    })
}

/** Those that took nothing, as nothing was owed then. What paid it may turn out not to have been made. */
const foundNothing = (facts: MoneySnapshot, loanId: string) =>
  openTo(facts, loanId).filter(
    ({ date: due, amount, reopened: waits }) =>
      takenBy(facts, { loanId, due, amount, waits }) === 0,
  )

/** A date of an item. */
interface ItemDate {
  itemId: string
  date: DateKey
}

/** An entry that comes, or takes the place of the one that it was. */
interface Given {
  before: Entry | null
  after: Entry | null
  /** The date of an item that it pays. */
  pays: ItemDate | null
  /** The date that it paid already, when somebody skips that. Left out, it is open again. */
  skips?: ItemDate | undefined
  /** What it paid already, when that has ended and goes on once the date is open again. */
  back?: ItemState | undefined
  /** The account of the item that it paid already. One that is long over is not among the facts. */
  paidFrom?: string | undefined
}

/** The plans of an account to pay somebody back that go on, of which more is paid with `payments`. */
function paidBack(
  facts: MoneySnapshot,
  accountId: string,
  payments: MoneySnapshot["payments"],
): readonly string[] {
  const [before, after] = [leftOfPlans(facts), leftOfPlans({ ...facts, payments })]
  return (
    facts.items
      // One with nothing left is over.
      .filter(({ item }) => item.accountId === accountId && item.amount > 0)
      .map(({ item }) => item.id)
      .filter((id) => (after.get(id)?.paid ?? 0) > (before.get(id)?.paid ?? 0))
  )
}

type TimePassed = ReturnType<typeof timePassed>

/**
 * Whether a payment takes more by `then` than by `now`: one that time has settled, one that is due by
 * today, or one of the days ahead, which take what is owed on the loan after those.
 */
function takesMore(now: TimePassed, then: TimePassed, loanId: string): boolean {
  const taken = ({ passed, facts }: TimePassed) =>
    new Map([
      ...passed.map(({ itemId, due, entry }) => [waitKey(itemId, due), entry.amount] as const),
      ...plannedUntil(facts, facts.today).map(
        ({ item, due, amount }) => [waitKey(item.id, due), amount] as const,
      ),
    ])
  const owed = ({ facts }: TimePassed) => Math.max(0, owedAfterToday(facts).get(loanId) ?? 0)
  const before = taken(now)
  return (
    [...taken(then)].some(([key, amount]) => amount > (before.get(key) ?? 0)) ||
    owed(then) > owed(now)
  )
}

const isOwnLoan = ({ accounts }: Pick<MoneySnapshot, "accounts">, id: string): boolean => {
  const own = accounts.find(({ account }) => account.id === id)?.account
  return own?.holder === "me" && own.loan !== null
}

/**
 * What is stored before an entry, and the facts after it. What a loan was to give on a day that is
 * over would be paid back by a payment that found nothing to pay then. The days ahead have never
 * counted on that, so those are closed first, whichever day the entry has. All that time has settled
 * for the loan is stored before them, as if the job had just run, or it would work with the entry as
 * well. What was not planned is new, and then so is what it lets a payment take.
 *
 * To change an entry is to delete the old one and enter the new one, with the job in between. So all
 * of this is asked of the facts without the old one. But what the loan gave for the same plan already
 * is what a payment that waits is to pay back. The days ahead count on that one, so it stays.
 */
export function beforeGiven(
  snapshot: MoneySnapshot,
  { before, after, pays, skips, back, paidFrom = before?.accountId }: Given,
  { now, idFor }: { now: number; idFor: Naming },
): { acts: readonly CheckAct[]; snapshot: MoneySnapshot } {
  const nothing = { acts: [], snapshot }
  if (after === null) return nothing
  const { accountId: loanId } = after
  if (changeOf(after, loanId) >= 0 || !isOwnLoan(snapshot, loanId)) return nothing
  const is = timePassed(snapshot, now)
  const itemId = pays?.itemId ?? after.itemId
  const settledIn = (facts: MoneySnapshot) => facts.items.find(({ item }) => item.id === itemId)
  // What the app took as made for that date gives way to it, like the entry that it was before.
  const paid = settledIn(is.facts)?.settlements.find(({ date }) => date === pays?.date)
  const assumed = is.facts.assumed.find(({ id }) => id === paid?.transactionId)
  const old = before?.id === assumed?.id ? null : before
  // As somebody would do it: the old one goes, the job runs, and then the answer takes its place.
  const all = back ? { ...is.facts, items: [...is.facts.items, back] } : is.facts
  const gone = old && withEntry(all, { before: old })
  const undone = gone
    ? timePassed(skips ? withSkipped(gone, skips) : gone, now)
    : { facts: is.facts, passed: [] }
  const facts = assumed ? withEntry(undone.facts, { before: assumed }) : undone.facts
  const others = assumed ? withEntry(is.facts, { before: assumed }) : is.facts

  const planned = settledIn(facts)
  const from = planned?.item.accountId ?? (before?.itemId === itemId ? paidFrom : undefined)
  /** What the loan was to give an entry for: a date of that item, or to pay somebody back. */
  const plansOf = (id: string | null, payments: MoneySnapshot["payments"]) => [
    ...(id !== null && id === itemId && from === loanId ? [id] : []),
    ...paidBack(facts, loanId, payments),
  ]
  const paidThen = paymentsAfter(others, { ...(old && { before: old }), after })
  const plans = plansOf(itemId, paidThen)
  if (plans.length === 0) return nothing
  // What the loan has given for it until now, and all as it is with that.
  const [given, until] = assumed ? [assumed, undone.facts] : [old, is.facts]
  const wasGiven =
    given?.accountId === loanId &&
    plansOf(given.itemId, until.payments).some((id) => plans.includes(id))

  const due = pays?.date ?? (old && paidDate(is.facts.items, old))
  const entered = withEntry(facts, {
    after: { ...after, itemId: due ? itemId : null },
    ...(due && { due }),
  })
  // An entry that is changed goes on paying the plans that it paid, not those of today.
  const then = withPlans({ ...entered, payments: paidThen })
  /** The dates on which the days ahead count, which share what the loan can take. */
  const countedOn = (all: MoneySnapshot) =>
    new Set(plannedUntil(all, all.today).map((move) => waitKey(move.item.id, move.due)))
  const known = countedOn(wasGiven ? until : facts)
  const asleep = openTo(facts, loanId).filter((one) => !known.has(waitKey(one.itemId, one.date)))
  const closed: ItemDate[] = []
  // One that is closed leaves its share to the next, which would find that instead.
  for (;;) {
    const counted = countedOn(closed.reduce(withSkipped, then))
    const woken = asleep.find((one) => counted.has(waitKey(one.itemId, one.date)))
    if (woken === undefined) break
    closed.push(woken)
  }
  // The job works with an answer by itself as long as no payment takes more then. Stored first, those
  // would keep what they take now, also where the loan gave less.
  if (assumed && pays && old === null && closed.length === 0) {
    const isStored = snapshot.assumed.some(({ id }) => id === assumed.id)
    const answered = withEntry(isStored ? withEntry(snapshot, { before: assumed }) : snapshot, {
      ...{ after: { ...after, itemId: pays.itemId }, due: pays.date },
    })
    const stored = { passed: is.passed, facts: then }
    if (!takesMore(stored, timePassed(answered, now), loanId)) return nothing
  }
  const acts = [
    ...[...is.passed, ...undone.passed]
      // What nobody but a person can settle stays so, also when the entry pays the bill it is about.
      .filter(({ entry, waits }) => waits || [entry.accountId, entry.toAccountId].includes(loanId))
      .filter((one) => one.itemId !== pays?.itemId || one.due !== pays.date)
      .map((one) => settledBy(one, idFor)),
    ...closed.map(({ itemId: id, date }): CheckAct => ({
      ...{ do: "skip-date", itemId: id, date },
    })),
  ]
  return { acts, snapshot: acts.reduce(withAct, snapshot) }
}

/**
 * What keeps the assumed payments of card bills as they were, but for those that somebody spoke of.
 * Without it an answer about one payment would have the app assume another one. A payment that
 * somebody made takes the place of an assumed one, so `believed`, which has all of those, can only
 * lower what was assumed `before`. What it leaves unpaid stays owed, also on a later bill.
 */
function pinned(
  { before, believed, answered }: Record<"before" | "believed" | "answered", MoneySnapshot>,
  spokenOf: ReadonlySet<string>,
): readonly CheckAct[] {
  const acts: CheckAct[] = []
  let after = answered
  for (const { accountId: cardId, bills } of believed.cards) {
    for (const { statementDate, dueDate: date } of bills) {
      if (spokenOf.has(waitKey(cardId, statementDate))) continue
      const [first, then, is] = [before, believed, after].map((facts) =>
        guessFor(facts, { cardId, date }),
      )
      const was = first && then && (then.amount < first.amount ? then : first)
      if (is?.amount === was?.amount) continue
      const act: CheckAct =
        was === undefined
          ? { do: "reopen-bill", cardId, statementDate }
          : { do: "keep", cardId, entry: { ...was, assumed: false } }
      acts.push(act)
      after = withAct(after, act)
    }
  }
  return acts
}

/** The cash account that is short, when money that left another one could have gone there. */
function cashShort({ accounts }: MoneySnapshot, accountId: string) {
  const own = accounts.find(({ account }) => account.id === accountId)?.account
  if (own?.holder !== "me" || own.cash || behaviourOf(own.behaviour).owes) return undefined
  return accounts
    .filter(({ account, balance, closed }) => {
      return account.holder === "me" && account.cash && !closed && balance < 0
    })
    .toSorted((a, b) => a.balance - b.balance)[0]
}

/**
 * What a check of an account stores, and the figures after it. The sheet, its preview and the server
 * all work with this, each on the facts that it has. `idFor` names a new entry.
 *
 * What somebody said is worked out twice: on what is stored, and as if the account had not been
 * looked at, which says how much is left that nobody could explain.
 */
export function afterCheck(
  snapshot: MoneySnapshot,
  { accountId, amount, expected, rows, missedWithdrawal }: Asked,
  known: { now: number; idFor: Naming },
): CheckOutcome | CheckProblem {
  const { today } = snapshot
  const now = momentIn(snapshot, known.now)
  const { facts: before, passed } = timePassed(snapshot, now)
  if (heldBy(before, accountId) !== expected) return "changed"
  const answered = answeredRows(rowsShown(plannedRows(before, { accountId, now, amount })), rows)
  if (typeof answered === "string") return answered

  const acts: CheckAct[] = []
  let [stored, unchecked, believed] = [snapshot, before, before]
  const take = (act: CheckAct, uncounted = act) => {
    acts.push(act)
    stored = withAct(stored, act)
    unchecked = withAct(unchecked, uncounted)
  }
  const pay = (
    planned: Entry,
    { beforeOther, settles }: { beforeOther: boolean } & Pick<CheckAct & { do: "pay" }, "settles">,
  ) => {
    const entry = { ...planned, id: known.idFor(planned.id) }
    const payment = (isInCheck: boolean): CheckAct => ({
      ...{ do: "pay", settles },
      entry: held(entry, (id) => (id === accountId ? isInCheck : beforeOther)),
    })
    take(payment(entry.date === today), payment(false))
    const isToCard = before.cards.some((card) => card.accountId === entry.toAccountId)
    if (isToCard) believed = withAct(believed, payment(false))
  }

  // All that time has settled is stored now, as if the job had just run. It would else work out what
  // is left from the new figure and the answers: another payment of a loan or of a card bill.
  const said = new Set(answered.map(({ row }) => row.key))
  for (const one of passed) {
    if (said.has(waitKey(one.itemId, one.due))) continue
    const act = settledBy(one, known.idFor)
    acts.push(act)
    stored = withAct(stored, act)
  }

  // What took nothing is open still, as nothing was owed then. From the new figure, or once another
  // payment was not made, it would take that. What somebody opened again waits for a person, so only
  // a new figure counts it as missed, or what the loan gave. Each for itself, as two that wait may
  // both be paid.
  const touched = new Set([accountId, ...answered.flatMap(({ row }) => row.otherId ?? [])])
  const gave = new Set(answered.flatMap(({ row }) => (row.happened ? [] : row.entry.accountId)))
  for (const loanId of touched) {
    for (const { itemId, date, reopened } of foundNothing(before, loanId)) {
      if (said.has(waitKey(itemId, date))) continue
      if (reopened && loanId !== accountId && !gave.has(loanId)) continue
      const act: CheckAct = { do: "skip-date", itemId, date }
      acts.push(act)
      stored = withAct(stored, act)
    }
  }

  for (const { row, beforeOther } of answered) {
    const { id, due: date, statementDate } = row
    if (statementDate !== null) {
      if (row.happened) take({ do: "reopen-bill", cardId: id, statementDate })
      else pay(row.entry, { beforeOther, settles: null })
    } else if (row.happened) take({ do: "reopen-date", itemId: id, date })
    else {
      const entry = cappedBy(unchecked, row.entry)
      const settles = entry.itemId === null ? null : { itemId: id, date }
      if (entry.amount > 0) pay(entry, { beforeOther, settles })
    }
  }
  pinned({ before, believed, answered: unchecked }, said).forEach((act) => {
    take(act)
  })

  const missing = heldBy(unchecked, accountId) - amount
  const cash = missing > 0 ? cashShort(unchecked, accountId) : undefined
  const withdrawal = cash
    ? { accountId: cash.account.id, name: cash.account.name, amount: missing }
    : null
  if (missedWithdrawal !== null) {
    const isOffered =
      missedWithdrawal.accountId === withdrawal?.accountId &&
      missedWithdrawal.amount === withdrawal.amount
    if (!isOffered || cash === undefined) return "changed"
    const entry = billPayment(
      { accountId: withdrawal.accountId },
      {
        ...{ id: "withdrawal", accountId, amount: missing, now },
        // It must come after the cash was counted, or it would change nothing there.
        date: cash.check.date === today ? today : addDays(today, -1),
      },
    )
    pay(entry, { beforeOther: false, settles: null })
  }

  const check = { accountId, amount, date: today, checkedAt: now, ofStatement: false }
  return {
    acts,
    // The withdrawal is all of the rest, also when it has the day before an older check of today.
    check: { ...check, gap: missedWithdrawal === null ? 0 - missing : 0 },
    withdrawal,
    snapshot: withCheck(stored, check),
  }
}
