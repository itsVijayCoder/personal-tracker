import type { Filled, StoredItem } from "@/modules/timeline/domain"
import type { Stored } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import type { Paise } from "@/shared/money"
import type { Context, UseCase } from "@/shared/use-case"
import {
  type BillAnswer,
  countsAfter,
  entryFrom,
  type EntryInput,
  entryProblems,
  type EntrySaved,
  isEnough,
  notEnough,
  type SaveEntryInput,
  isStoredAs,
  paysTheSame,
  type StoredEntry,
} from "../domain"
import { entryChange, type EntryStep } from "./after"
import { answered, toCard } from "./answers"
import { refuseDoubts } from "./doubts"
import { teach } from "./learned-words"
import { putIntoGoal, withItsGoal } from "./goals"
import { toLists } from "./listed"
import { refuseOld } from "./plans"
import type { KnownEntry, MoneyPorts, MoneyReader, StoredLists } from "./ports"
import { gone, isPersonIn, newRow, refuseProblems, rowToSave, seen } from "./rows"
import { letGo } from "./settlements"
import { nothingStored, storeMoney, type ToStore } from "./store"

export type EntryPorts = Pick<MoneyPorts, "commit"> & {
  money: Pick<MoneyReader, "listsAndEntry">
}

export interface Typed extends EntryStep {
  after: StoredEntry
  /** It is there just like that, as the answer to the same request was lost or nothing changed. */
  isStored: boolean
}

/** The plan that an entry is filled in for. */
const planOf = ({ items }: Pick<StoredLists, "items">, { fills }: Pick<EntryInput, "fills">) =>
  items.find(({ id, since }) => id === fills && since !== null)

/** Refuses an entry of the day of a check that its form did not know, where it makes a difference. */
function refuseUnseen(
  { checks, accounts }: StoredLists,
  entry: StoredEntry,
  { seenCheck = Number.MAX_SAFE_INTEGER }: EntryInput,
): void {
  const isHeld = { ...entry, beforeCheck: true, toBeforeCheck: true }
  const unseen = checks.find(
    (check) =>
      check.checkedAt > seenCheck &&
      [entry.accountId, entry.toAccountId].includes(check.accountId) &&
      countsAfter(check, entry) &&
      !countsAfter(check, isHeld),
  )
  if (unseen === undefined) return
  const name = accounts.find(({ id }) => id === unseen.accountId)?.name ?? "The account"
  throw new AppError(
    "conflict",
    `${name} was checked in the meantime. Say whether this was before that.`,
  )
}

/** The row for what a form sends about an entry that is there, or a new one. */
export function entryToStore(
  stored: StoredLists,
  known: KnownEntry | null,
  typed: EntryInput,
  { today, now }: Pick<Context, "today" | "now">,
  /** What it pays, when that is a date of an item. */
  { item = null, ...date }: { item?: StoredItem | null } & Omit<Filled, "fills"> = {},
): Typed {
  const paid = item ?? planOf(stored, typed) ?? null
  // A new one that says nothing of a goal is for that of what it pays.
  const goalId = typed.goalId === undefined && known === null ? paid?.goalId : typed.goalId
  const input =
    goalId === undefined
      ? typed
      : { ...typed, goalId: withItsGoal(stored, { ...typed, goalId }).goalId }
  const checksOf = (id: string) =>
    [...stored.checks, ...stored.cardChecks].filter(({ accountId }) => accountId === id)
  const rowFor = (before: StoredEntry | null): StoredEntry => ({
    ...(before ?? { ...newRow(input.id), clientId: null, personSince: null }),
    ...entryFrom(input, before, { now, checksOf }),
  })
  if (known !== null && isStoredAs(known.row, input)) {
    const before = { ...known.row, version: input.version || known.row.version }
    return { before, after: rowFor(before), isStored: true }
  }
  const { before, isRepeated } = rowToSave(known === null ? [] : [known.row], input)
  if (isRepeated) {
    throw new AppError(
      "conflict",
      "This was saved already, and was changed since. You will find it under All entries.",
    )
  }
  refuseProblems(
    entryProblems(input, toLists(stored, today), {
      ...{ before, today },
      ofItem: paid,
    }),
  )
  const after = rowFor(before)
  refuseUnseen(stored, after, input)
  if (before === null) refuseOld(stored, after, { fills: typed.fills, ...date }, { today })
  else if (before.amount !== after.amount && !isEnough(after))
    throw new AppError("rule", notEnough, { amount: notEnough })
  return { before, after, isStored: false }
}

/**
 * Adds an entry, or changes one in any way, also from one kind to another. One that paid a bill
 * goes on paying it, unless it is of another kind or goes elsewhere now: then somebody says what
 * becomes of the bill.
 * One that looks like something that is due is stored once somebody has said that it is not.
 */
export const makeSaveEntry =
  ({ money, commit }: EntryPorts): UseCase<SaveEntryInput, EntrySaved & { forGoal: Paise }> =>
  async ({ fromGoals, ...input }, context) => {
    const asked = await money.listsAndEntry(context.today, input.id, toCard(input))
    return storeTyped({ commit }, asked, { input, from: fromGoals }, context)
  }

/** Stores what a form sends about an entry, with what it says of items and of the bills of cards. */
export async function storeTyped(
  { commit }: Pick<MoneyPorts, "commit">,
  { stored, entry: known, oldBills }: Awaited<ReturnType<MoneyReader["listsAndEntry"]>>,
  { input, from }: { input: EntryInput; from: ToStore["from"] },
  context: Context,
): Promise<EntrySaved & { forGoal: Paise }> {
  const { today } = context
  const { isStored, ...typed } = entryToStore(stored, known, input, context)
  const nothing = () => ({
    ...nothingStored(stored, [known?.row.accountId, known?.row.toAccountId], today),
    forGoal: putIntoGoal(stored, known?.row),
  })
  if (isStored && input.version === 0) return nothing()

  const isOther =
    typed.before !== null && !paysTheSame(typed.before, typed.after, isPersonIn(stored))
  const opened = isOther ? letGo(stored, known, input.bill, context) : []
  const written = isOther ? { ...typed.after, itemId: null } : typed.after
  const { after, reopens } = answered(
    stored,
    {
      ...{ before: typed.before ? [typed.before] : [], after: written },
      ...{ paysBill: input.paysBill, oldBills },
    },
    today,
  )
  const step = { before: typed.before, after }
  const isSame = isStored && after.notForBill === step.before?.notForBill && reopens.length === 0
  if (isSame) return nothing()
  // What pays off a plan is nothing else, and was said to be that.
  if (planOf(stored, input) === undefined)
    refuseDoubts(stored, step, { today, notFor: input.notFor })
  const changes = [...opened, entryChange(step), ...teach(stored, step.before, after)]
  return {
    ...(await storeMoney(
      { commit },
      stored,
      { changes, reopens, known, bill: input.bill, from },
      context,
    )),
    forGoal: putIntoGoal(stored, after),
  }
}

/** Deletes an entry. Undo brings it back. If it paid a bill, somebody says what becomes of that. */
export const makeRemoveEntry =
  ({
    money,
    commit,
  }: EntryPorts): UseCase<
    Pick<Stored, "id" | "version"> & {
      bill?: BillAnswer | undefined
      fromGoals?: ToStore["from"]
    },
    EntrySaved
  > =>
  async ({ bill, fromGoals: from, ...given }, context) => {
    const { stored, entry: known } = await money.listsAndEntry(context.today, given.id, null)
    if (known === null) throw gone()
    const before = seen([known.row], given)
    const changes = [...letGo(stored, known, bill, context), entryChange({ before, after: null })]
    return storeMoney({ commit }, stored, { changes, from }, context)
  }
