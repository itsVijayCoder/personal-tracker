import {
  changeItem,
  firstDate,
  hasSameFigures,
  isLoanPayment,
  type ItemChange,
  type ItemInput,
  itemProblems,
  neverHappened,
  nextOpen,
  nextToChange,
  type StoredItem,
} from "@/modules/timeline/domain"
import { type Change, movedVersion, type Stored } from "@/shared/commit"
import { addDays, type DateKey } from "@/shared/date"
import { AppError } from "@/shared/errors"
import { newId } from "@/shared/id"
import type { UseCase } from "@/shared/use-case"
import { itemOf, stateOf } from "./items"
import { toLists } from "./listed"
import type { MoneyPorts, MoneyRows, StoredLists } from "./ports"
import { newRow, refuseProblems, rowToSave, seen } from "./rows"

type Changes = Change<MoneyRows>[]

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

/** The columns that a form fills. Only a subscription has a trial, its use and a link to cancel. */
function columnsOf(input: ItemInput): Omit<ItemChange, "status" | "clientId" | "rateBps"> {
  const { entryKind, label, accountId, toAccountId, name, amount, categoryId } = input
  const { rule, startsOn, isMainIncome, trialEnds, tracksUse, cancelUrl } = input
  const isSubscription = label === "subscription"
  return {
    ...{ entryKind, label, accountId, toAccountId, name, amount, categoryId },
    ...{ rule, startsOn, isMainIncome },
    trialEnds: isSubscription ? trialEnds : null,
    tracksUse: isSubscription && tracksUse,
    cancelUrl: isSubscription ? cancelUrl : null,
  }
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
  const isSettledLater = state.settlements.some(
    ({ date, result }) => date >= startsOn && result !== "reopened",
  )
  if (isSettledLater) {
    throw new AppError("rule", "A later date of it is settled already. Choose a day after that.")
  }
  const isNew = neverHappened(state, today)
  const wanted = { ...row, ...change, startsOn }
  const { changed, started } = changeItem(row, wanted, { next, isNew, id: newId() })
  return [
    update(row, changed),
    ...(started === null ? [] : [{ op: "insert", table: "items", row: started } as const]),
  ]
}

/** There is one main income. Another one that was it goes on as any other from its next date. */
const unmarkOthers = (stored: StoredLists, seriesId: string, today: DateKey): Changes =>
  stored.items
    .filter((one) => one.isMainIncome && one.seriesId !== seriesId && one.status === "active")
    .filter((one) => nextToChange(stateOf(stored, one, today), today) !== null)
    .flatMap((one) => changesOf(stored, one, { isMainIncome: false }, today))

/** Adds what repeats or happens on a day to come, or changes it from its next date on. */
export const makeSaveItem =
  ({ money, commit }: MoneyPorts): UseCase<ItemInput, { changeId: string | null }> =>
  async (input, context) => {
    const { today } = context
    const stored = await money.lists(today)
    const { before, isRepeated } = rowToSave(stored.items, input)
    if (isRepeated) return { changeId: null }
    const columns = columnsOf(input)
    if (before !== null) {
      refuseLoan(before)
      if (before.entryKind !== input.entryKind) {
        throw new AppError("rule", "It cannot become something else. End it and add another one.")
      }
      // Nothing was changed, or the answer to the change was lost.
      const isThere = stored.items.some(
        (one) =>
          one.seriesId === before.seriesId &&
          one.endsOn === null &&
          nextToChange(stateOf(stored, one, today), today) === input.startsOn &&
          one.name === columns.name &&
          one.categoryId === columns.categoryId &&
          one.label === columns.label &&
          one.tracksUse === columns.tracksUse &&
          one.cancelUrl === columns.cancelUrl &&
          hasSameFigures(one, columns),
      )
      if (isThere) return { changeId: null }
      if (stored.items.some(({ id, version }) => id === before.id && version !== before.version)) {
        throw movedVersion()
      }
    }
    refuseProblems(
      itemProblems(input, toLists(stored, today), { before: before && itemOf(before), today }),
    )

    const seriesId = before?.seriesId ?? input.id
    const added: StoredItem = {
      ...newRow(input.id),
      ...{ seriesId, endsOn: null, rateBps: null, status: "active", clientId: null },
      ...columns,
    }
    const own: Changes =
      before === null
        ? [{ op: "insert", table: "items", row: added }]
        : changesOf(stored, before, columns, today)
    const others = input.isMainIncome ? unmarkOthers(stored, seriesId, today) : []
    return commit.commit([...own, ...others], { label: input.name, undo: true }, context)
  }

/**
 * Ends what repeats: nothing of it is due after today. What was due stays, and so does an open date
 * that has come. One that has no past at all is deleted.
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
    const state = stateOf(stored, row, today)
    const isAhead = neverHappened(state, today) && firstDate(state.item) > today
    const about = { label: row.name, undo: true }
    if (isAhead && !stored.uses.some(({ itemId }) => itemId === row.id)) {
      const change = { op: "delete", table: "items", before: row } as const
      return { ...(await commit.commit([change], about, context)), deleted: true }
    }
    const next = nextOpen(state, today)
    if (next === null) return { changeId: null, deleted: false }
    const change = update(row, { ...row, endsOn: addDays(next, -1) })
    return { ...(await commit.commit([change], about, context)), deleted: false }
  }
