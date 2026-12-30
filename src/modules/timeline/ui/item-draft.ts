import { categoryMeant, mayPay } from "@/modules/entry/domain"
import { isHidden, mayHaveGoal, type MoneyLists, shownCategories } from "@/modules/money/domain"
import { addDays, addMonths, type DateKey, dateKey } from "@/shared/date"
import { newId } from "@/shared/id"
import { type Paise, readAmount } from "@/shared/money"
import {
  type ItemInput,
  itemInput,
  roomFor,
  itemProblems,
  type MoneySnapshot,
  type Repeat,
  type Repeating,
  repeatOf,
  ruleFor,
  tooMuchText,
} from "../domain"

/** What can be added on its own. A transfer that repeats begins on the Add screen. */
export type NewKind = "bill" | "subscription" | "income"

/** An item as it is being filled in. An amount is undefined while it is still as it is stored. */
export interface ItemDraft extends Pick<
  ItemInput,
  "id" | "version" | "entryKind" | "label" | "name" | "toAccountId" | "isMainIncome" | "tracksUse"
> {
  /** The goal that each entry of it is for. */
  goalId: string | null
  amount: string | undefined
  repeat: Repeat | null
  /** What stands in the field for its next day, which need not be one. */
  startsOn: string
  /** Null when there is no account that can pay. */
  accountId: string | null
  /** Null until somebody picks one. The name says it before that, if it can. */
  categoryId: string | null
  /** Nothing is charged before the next day. */
  isTrial: boolean
  cancelUrl: string
}

const accountsFor = (kind: ItemInput["entryKind"], { accounts }: Pick<MoneyLists, "accounts">) =>
  accounts.filter((account) => mayPay(kind, account))

export function newItem(
  label: NewKind,
  { lists, today, hasMainIncome }: { lists: MoneyLists; today: DateKey; hasMainIncome: boolean },
): ItemDraft {
  const entryKind = label === "income" ? "in" : "out"
  const all = accountsFor(entryKind, lists)
  const usual = entryKind === "in" ? lists.incomeAccountId : lists.payAccountId
  const isSubscription = label === "subscription"
  const isMainIncome = label === "income" && !hasMainIncome
  const own = shownCategories(lists.categories).find(({ starter }) => starter === "subscriptions")
  return {
    ...{ id: newId(), version: 0, entryKind, label, amount: "" },
    // What it is for most people. Its category follows from that.
    name: isMainIncome ? "Salary" : "",
    repeat: { unit: "month", every: 1 },
    startsOn: label === "bill" ? addDays(today, 7) : addMonths(today, 1),
    accountId: (all.find(({ id }) => id === usual) ?? all[0])?.id ?? null,
    toAccountId: null,
    goalId: null,
    categoryId: isSubscription ? (own?.id ?? null) : null,
    isMainIncome,
    ...{ isTrial: false, tracksUse: isSubscription, cancelUrl: "" },
  }
}

/** Whether the trial still goes on: nothing of it was charged yet. */
const inTrial = ({ item: { trialEnds }, changesOn }: Repeating) =>
  trialEnds !== null && changesOn !== null && trialEnds >= changesOn

/** The form as it opens for something that goes on. */
export function startItem(before: Repeating): ItemDraft {
  const { item, details, changesOn } = before
  const { id, entryKind, label, name, accountId, toAccountId, categoryId, isMainIncome } = item
  const { goalId } = item
  const { version, tracksUse, cancelUrl } = details
  return {
    ...{ id, version, entryKind, label, name, accountId, toAccountId, categoryId, isMainIncome },
    goalId,
    ...{ amount: undefined, repeat: repeatOf(item.rule), startsOn: changesOn ?? item.startsOn },
    ...{ isTrial: inTrial(before), tracksUse, cancelUrl: cancelUrl ?? "" },
  }
}

export type ItemProblems = Partial<Record<keyof ItemInput, string>>

interface About {
  before: Repeating | null
  lists: MoneyLists
  snapshot: MoneySnapshot
  write: (amount: Paise) => string
}

/** The category that will be stored: the picked one, or the one that its name stands for. */
export function categoryOfDraft(
  { entryKind, categoryId, name }: ItemDraft,
  lists: MoneyLists,
): string | null {
  if (categoryId !== null || entryKind === "move") return categoryId
  const meant = categoryMeant(name, entryKind, lists)
  const category = lists.categories.find(({ id }) => id === meant)
  return category === undefined || isHidden(category, lists.categories) ? null : category.id
}

/** What the form would send, or what is wrong with it by field. */
export function checkItem(
  draft: ItemDraft,
  { before, lists, snapshot, write }: About,
): { problems: ItemProblems; input: ItemInput | null } {
  const { id, version, entryKind, label, name, toAccountId, repeat, tracksUse, isTrial } = draft
  const link = draft.cancelUrl.trim()
  const { today } = snapshot
  const { data: startsOn } = dateKey.safeParse(draft.startsOn)
  const old = before?.item ?? null
  const over = before !== null && !inTrial(before) ? before.item.trialEnds : null
  const input: ItemInput = {
    ...{ id, version, entryKind, label, name, toAccountId, tracksUse },
    accountId: draft.accountId ?? "",
    goalId: mayHaveGoal(draft, lists.accounts) ? draft.goalId : null,
    // Nobody changed it, so it is what is stored by now.
    ...(draft.amount !== undefined
      ? { amount: readAmount(draft.amount) ?? Number.NaN }
      : old !== null && old.since !== null && { shown: old.amount }),
    categoryId: categoryOfDraft(draft, lists),
    startsOn: startsOn ?? today,
    rule: ruleFor(repeat, startsOn ?? today, before?.item.rule),
    isMainIncome: draft.isMainIncome && repeat !== null,
    trialEnds: isTrial ? (startsOn ?? today) : over,
    cancelUrl: link === "" ? null : link,
  }
  const amount = input.amount ?? old?.amount
  const stays = amount !== undefined && roomFor(snapshot, { ...input, amount }) !== null
  const problems: ItemProblems = {
    // What pays nobody back any more cannot stay on a day that is over.
    ...itemProblems(input, lists, {
      before: old && { ...old, since: stays ? old.since : null },
      today,
    }),
    ...(startsOn === undefined && { startsOn: "Choose a day." }),
    ...(draft.accountId === null && { accountId: "Add an account first." }),
  }
  const read = itemInput.safeParse(input)
  for (const { path, message } of read.error?.issues ?? []) {
    const field = path[0] as keyof ItemInput
    problems[field] ??= message
  }
  if (problems.amount === undefined && amount !== undefined) {
    const tooMuch = tooMuchText(snapshot, { ...input, amount }, write)
    if (tooMuch !== null) problems.amount = `${tooMuch}.`
  }
  const isRight = Object.keys(problems).length === 0
  return { problems, input: isRight && read.success ? read.data : null }
}
