import {
  changeItem,
  entryFor,
  firstDate,
  hasSameFigures,
  isInTrial,
  isLoanPayment,
  isSameWay,
  type ItemChange,
  itemProblems,
  neverHappened,
  nextOpen,
  nextToChange,
  occurrences,
  openOccurrences,
  type SaveItemInput,
  type StoredItem,
} from "@/modules/timeline/domain"
import { type Change, movedVersion, type Stored } from "@/shared/commit"
import { addDays, type DateKey } from "@/shared/date"
import { AppError } from "@/shared/errors"
import { newId } from "@/shared/id"
import { invariant } from "@/shared/invariant"
import type { UseCase } from "@/shared/use-case"
import type { EntrySaved } from "../domain"
import { entryChange, storedAfter } from "./after"
import { answered, toCard } from "./answers"
import { refuseDoubts } from "./doubts"
import { factsOf } from "./facts"
import { withItsGoal } from "./goals"
import { itemOf, stateOf } from "./items"
import { toLists } from "./listed"
import { teach } from "./learned-words"
import type { MoneyPorts, MoneyReader, MoneyRows, StoredLists } from "./ports"
import { endPlan, leftOf, oldAmount, planChanges, promisedAt, refuseOld } from "./plans"
import { newRow, refuseProblems, rowToSave, seen } from "./rows"
import { entryToStore } from "./save-entry"
import { endWholly, saidInSeries, withWaiting } from "./settlements"
import { nothingStored, storeMoney } from "./store"

type Changes = Change<MoneyRows>[]

const isOn = (item: StoredItem, date: DateKey): boolean => occurrences(item, date, date).length > 0

const update = (before: StoredItem, after: StoredItem): Changes[number] => ({
  op: "update",
  table: "items",
  before,
  after,
})

/** What a loan costs and is paid with is one thing, and belongs to its account. */
function refuseLoan(row: StoredItem): void {
  if (isLoanPayment(row)) {
    throw new AppError("rule", "This is the payment of a loan. Change it on the page of the loan.")
  }
}

type Columns = Omit<ItemChange, "status" | "clientId" | "rateBps" | "since" | "until">
type Form = Omit<SaveItemInput, "entry" | "fills" | "shown" | "fromGoals"> &
  Pick<StoredItem, "amount">

/** The columns that a form fills. Only a subscription has a trial, its use and a link to cancel. */
function columnsOf(stored: StoredLists, input: Form, before: StoredItem | null): Columns {
  const { entryKind, label, accountId, toAccountId, name, amount, categoryId } = input
  const { rule, startsOn, isMainIncome, trialEnds, tracksUse, cancelUrl } = input
  const isSubscription = label === "subscription"
  const { goalId = before?.goalId ?? null } = input
  return {
    ...{ entryKind, label, name, amount, categoryId },
    ...withItsGoal(stored, { accountId, toAccountId, goalId }),
    ...{ rule, startsOn, isMainIncome },
    trialEnds: isSubscription ? trialEnds : null,
    tracksUse: isSubscription && tracksUse,
    cancelUrl: isSubscription ? cancelUrl : null,
  }
}

/** Whether an item says what a form does, apart from its days. */
const isSameAs = (row: StoredItem, columns: Columns): boolean =>
  row.name === columns.name &&
  row.categoryId === columns.categoryId &&
  row.label === columns.label &&
  row.tracksUse === columns.tracksUse &&
  row.cancelUrl === columns.cancelUrl &&
  hasSameFigures(row, columns)

/** Refuses a day that is not after all that is settled: it would be there twice. */
function refuseSettled(
  stored: StoredLists,
  { seriesId, startsOn }: Pick<StoredItem, "seriesId" | "startsOn">,
): void {
  const isSettledLater = saidInSeries(stored, seriesId).some(
    ({ date, result }) => date >= startsOn && result !== "reopened",
  )
  if (isSettledLater) {
    throw new AppError("rule", "A later date of it is settled already. Choose a day after that.")
  }
}

/**
 * What somebody said of a day goes once the item pays somebody back, unless that is still a day of what
 * it was before. Or it would be said of whatever the plan becomes.
 */
const forgetWaiting = (stored: StoredLists, changed: StoredItem): Changes => {
  const parts = [...stored.items.filter(({ id }) => id !== changed.id), changed].filter(
    ({ seriesId, since }) => seriesId === changed.seriesId && since === null,
  )
  return saidInSeries(stored, changed.seriesId)
    .filter(({ date, result }) => result === "reopened" && !parts.some((one) => isOn(one, date)))
    .map((before) => ({ op: "delete", table: "settlements", before }))
}

/** Stores a change of an item, which has to have a date to come. */
function changesOf(
  stored: StoredLists,
  row: StoredItem,
  change: Partial<ItemChange>,
  today: DateKey,
): Changes {
  const state = stateOf(stored, row, today)
  const next = nextToChange(state, today)
  if (next === null) throw new AppError("rule", "This is over. Add a new one instead.")
  const { startsOn = next } = change
  refuseSettled(stored, { ...row, startsOn })
  const isNew = neverHappened(state, today)
  const wanted = { ...row, ...change, startsOn }
  const { changed, started } = changeItem(row, wanted, { next, isNew, id: newId() })
  return withWaiting(stored, [
    update(row, changed),
    ...(started === null ? [] : [{ op: "insert", table: "items", row: started } as const]),
    ...(wanted.since === null ? [] : forgetWaiting(stored, changed)),
  ])
}

/** There is one main income. Another one that was it goes on as any other from its next date. */
const unmarkOthers = (stored: StoredLists, seriesId: string, today: DateKey): Changes =>
  stored.items
    .filter((one) => one.isMainIncome && one.seriesId !== seriesId && one.status === "active")
    .filter((one) => nextToChange(stateOf(stored, one, today), today) !== null)
    .flatMap((one) => changesOf(stored, one, { isMainIncome: false }, today))

type Ports = Pick<MoneyPorts, "commit"> & {
  money: Pick<MoneyReader, "lists" | "listsAndEntry">
}

/**
 * Adds what repeats or happens on a day to come, or changes it from its next date on. A new one can
 * come with the entry that it repeats. Both are stored together, so Undo takes back both.
 */
export const makeSaveItem =
  ({ money, commit }: Ports): UseCase<SaveItemInput, EntrySaved> =>
  async ({ entry, fills, shown, fromGoals: from, ...input }, context) => {
    const { today } = context
    const {
      stored,
      entry: known,
      oldBills,
    } = entry === undefined
      ? { stored: await money.lists(today), entry: null, oldBills: [] }
      : await money.listsAndEntry(today, entry.id, toCard(entry))
    const nothing = () =>
      nothingStored(stored, [known?.row.accountId, known?.row.toAccountId], today)
    const { before, isRepeated } = rowToSave(stored.items, input)
    const isPlan = before !== null && before.since !== null
    // What is left of a plan is known here, and may be another amount than a form still shows.
    const left = isPlan ? leftOf(stored, before, context) : before?.amount
    if (left === 0) throw new AppError("rule", "This is over. Add a new one instead.")
    const amount = input.amount ?? left
    invariant(amount !== undefined, "something new without an amount")
    const form = { ...input, amount }
    const columns = columnsOf(stored, form, before)
    if (isRepeated) {
      const row = stored.items.find(({ id }) => id === input.id)
      if (row?.startsOn === columns.startsOn && isSameAs(row, columns)) return nothing()
      throw new AppError(
        "conflict",
        "This was saved already. Change it under Bills and subscriptions.",
      )
    }
    /** A plan that only its day, name or payer was changed of is what was said before. */
    const isKept =
      isPlan &&
      amount === left &&
      columns.rule.repeats === "once" &&
      isSameWay(factsOf(stored, today), before, columns)
    if (before !== null) {
      refuseLoan(before)
      if (before.entryKind !== input.entryKind) {
        throw new AppError("rule", "It cannot become something else. End it and add another one.")
      }
      const same = isKept ? { ...columns, amount: before.amount } : columns
      // Nothing was changed, or the answer to the change was lost.
      const isThere = stored.items.some(
        (one) =>
          one.seriesId === before.seriesId &&
          one.endsOn === null &&
          one.status === "active" &&
          (isKept || one.since === null) &&
          nextToChange(stateOf(stored, one, today), today) === input.startsOn &&
          isSameAs(one, same),
      )
      if (isThere) return nothing()
      if (stored.items.some(({ id, version }) => id === before.id && version !== before.version)) {
        throw movedVersion()
      }
    }
    // What is said anew is the amount that somebody saw.
    if (isPlan && !isKept && input.amount === undefined && (shown ?? left) !== left)
      throw oldAmount()
    const since =
      before === null
        ? null
        : isKept
          ? before.since
          : promisedAt(stored, { ...columns, id: before.id }, context)
    refuseProblems(
      itemProblems(form, toLists(stored, today), {
        // What pays nobody back any more cannot stay on a day that is over.
        before: before && { ...itemOf(before), since },
        today,
      }),
    )

    if (before === null) {
      const about = { id: input.id, amount, date: columns.startsOn, now: context.now }
      const item = { ...columns, id: input.id, seriesId: input.id, endsOn: null, since: null }
      refuseOld(stored, entryFor(item, about), { fills }, context)
    }

    const seriesId = before?.seriesId ?? input.id
    /** What is stored of the item, once `first` is. */
    const itemAfter = (first: Changes): Changes => {
      if (before === null) {
        const row = {
          ...{
            ...newRow(input.id),
            ...columns,
            seriesId,
            endsOn: null,
            rateBps: null,
            until: null,
          },
          ...({ status: "active", clientId: null } as const),
        }
        const then = storedAfter(stored, first, today)
        const promised = { ...row, since: promisedAt(then, row, context) }
        // The day on which something comes back is asked only of what is lent or borrowed.
        if (entry !== undefined && row.rule.repeats === "once" && promised.since === null) {
          throw new AppError("conflict", "Nothing comes back of this any more. Look at it again.")
        }
        return [{ op: "insert", table: "items", row: promised }]
      }
      const said = { ...columns, since, amount: isKept ? before.amount : amount }
      if (!isPlan) return changesOf(stored, before, said, today)
      const after = { ...before, ...said }
      if (since === null) refuseSettled(stored, after)
      return planChanges(stored, { before, after, isNew: !isKept }, context)
    }
    const others = input.isMainIncome ? unmarkOthers(stored, seriesId, today) : []
    const typed = entry && entryToStore(stored, known, entry, context)
    if (typed === undefined || typed.isStored) {
      const changes = [...itemAfter([]), ...others]
      const { changeId } = await commit.commit(changes, { label: input.name, undo: true }, context)
      return { ...nothing(), changeId }
    }
    const { before: was } = typed
    const { after, reopens } = answered(
      stored,
      {
        before: was ? [was] : [],
        after: typed.after,
        ...{ paysBill: entry?.paysBill, oldBills },
      },
      today,
    )
    const step = { before: was, after }
    refuseDoubts(stored, step, { today, notFor: entry?.notFor })
    const first = [entryChange(step), ...teach(stored, step.before, step.after)]
    return storeMoney(
      { commit },
      stored,
      { changes: [...itemAfter(first), ...others, ...first], reopens, from },
      context,
    )
  }

/**
 * Ends what was planned to pay somebody back for good, also when its day has come. Ends what repeats
 * so that nothing of it is due after today: what was due stays, and so does an open date that has come,
 * but not in a trial, where nothing is charged. One that has no past at all is deleted.
 */
export const makeEndItem =
  ({
    money,
    commit,
  }: MoneyPorts): UseCase<
    Pick<Stored, "id" | "version">,
    { changeId: string | null; deleted: boolean }
  > =>
  async (given, context) => {
    const { today } = context
    const stored = await money.lists(today)
    const row = seen(stored.items, given)
    refuseLoan(row)
    const about = { label: row.name, undo: true }
    if (row.since !== null) {
      const changes = row.status === "ended" ? [] : [endPlan(row, context)]
      return { ...(await commit.commit(changes, about, context)), deleted: false }
    }
    const state = stateOf(stored, row, today)
    const isAhead = neverHappened(state, today) && firstDate(state.item) > today
    const isUsed = stored.uses.some(({ itemId }) => itemId === row.id)
    if (isAhead && !isUsed) {
      const change = { op: "delete", table: "items", before: row } as const
      return { ...(await commit.commit([change], about, context)), deleted: true }
    }
    const next = nextOpen(state, today)
    const waiting = openOccurrences(state, today, today).map(({ due }) => due)
    if (waiting.length > 0 && isInTrial(row, today)) {
      const ended = endWholly(stored, row, { waiting, next }, context)
      return { ...(await commit.commit(ended, about, context)), deleted: false }
    }
    if (next === null) {
      // Another device has changed it, and what goes on since is another row.
      const goesOn = stored.items.some(
        (one) =>
          one.seriesId === row.seriesId &&
          one.status === "active" &&
          nextOpen(stateOf(stored, one, today), today) !== null,
      )
      if (goesOn) throw movedVersion()
      return { changeId: null, deleted: false }
    }
    const change = update(row, { ...row, endsOn: addDays(next, -1) })
    return { ...(await commit.commit([change], about, context)), deleted: false }
  }
