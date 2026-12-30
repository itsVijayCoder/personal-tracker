import { addDays, type DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import {
  type BalanceCheck,
  behaviourOf,
  type CheckInput,
  type Entry,
  isGuess,
} from "@/modules/money/domain"
import {
  billPayment,
  cappedBy,
  heldBy,
  momentIn,
  type PlannedRow,
  plannedRows,
  rowsShown,
  timePassed,
} from "./check-rows"
import { type MoneySnapshot, waitKey } from "./snapshot"
import { owedNothing } from "./movements"
import { openOccurrences } from "./open"
import { withBillReopened, withCheck, withEntry, withReopened, withSkipped } from "./with-entry"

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
  known: { now: number; idFor: (key: string) => string },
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

  // What time has settled on this account, and on those that an answer changes, is stored now. The
  // job would work it out from the new figure and the answers: take nothing for the last payment of
  // a loan that is known to be cleared, or have another payment of a card bill wait for a person.
  const said = new Set(answered.map(({ row }) => row.key))
  const touched = new Set([accountId, ...answered.flatMap(({ row }) => row.otherId ?? [])])
  for (const { itemId, due: date, entry, waits } of passed) {
    const sides = [entry.accountId, entry.toAccountId]
    if (!sides.some((id) => id !== null && touched.has(id))) continue
    if (said.has(waitKey(itemId, date))) continue
    const act: CheckAct = waits
      ? { do: "reopen-date", itemId, date }
      : {
          ...{ do: "pay", settles: { itemId, date } },
          entry: { ...entry, id: known.idFor(entry.id) },
        }
    acts.push(act)
    stored = withAct(stored, act)
  }

  // What took nothing is open still, also what somebody opened again, as nothing was owed then. From
  // the new figure it would take that. Each for itself, as two that wait may both be paid.
  for (const state of before.items) {
    const { id: itemId, toAccountId, amount } = state.item
    if (toAccountId !== accountId) continue
    for (const { due: date } of openOccurrences(state, today, today)) {
      if (date === today || said.has(waitKey(itemId, date))) continue
      if (!owedNothing(before, { loanId: accountId, due: date, amount })) continue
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
