import { type MoneyLists, nameKey, shortName, transferName } from "@/modules/money/domain"
import {
  type Item,
  longestGap,
  type MoneySnapshot,
  occurrences,
  type Rule,
  ruleFor,
  type SaveItemInput,
  tooMuchText,
} from "@/modules/timeline/domain"
import { addDays, type DateKey } from "@/shared/date"
import { invariant } from "@/shared/invariant"
import type { Paise } from "@/shared/money"
import { type Draft, isForSubscription, linkOf, toEntry } from "./draft"
import { paysBackName, wayBack } from "./pay-back"

/** Whether it repeats, comes back or lies ahead, so that something of it is still to come. */
export const isPlanned = ({ repeat, backOn, date }: Draft, today: DateKey): boolean =>
  repeat !== null || backOn !== null || date > today

/** The next time after its own day, today or later. */
function nextAfter(date: DateKey, rule: Rule, today: DateKey): DateKey {
  const dated = { rule, startsOn: date, endsOn: null, trialEnds: null }
  const from = date < today ? today : addDays(today, 1)
  const [next] = occurrences(dated, from, addDays(from, longestGap(rule)))
  invariant(next !== undefined, "something that repeats without a next date")
  return next
}

function nameOf(draft: Draft, lists: MoneyLists): string {
  const { mode, note, categoryId, accountId, toAccountId } = draft
  const { accounts, people, categories } = lists
  if (nameKey(note) !== "") return shortName(note)
  const paysBack = mode === "move" ? paysBackName(draft, lists) : null
  if (paysBack !== null) return shortName(paysBack)
  const sideOf = (id: string | null) => [...accounts, ...people].find((one) => one.id === id)
  const [from, to] = [sideOf(accountId), sideOf(toAccountId)]
  const category = categories.find(({ id }) => id === categoryId)
  return shortName(mode === "move" && from && to ? transferName(from, to) : (category?.name ?? ""))
}

const labels = { out: "bill", in: "income", move: "move" } as const satisfies Partial<
  Record<Item["entryKind"], Item["label"]>
>

/** The day on which it comes back, with the way it goes. One that lies ahead itself has none yet. */
function comesBack(draft: Draft, lists: MoneyLists, today: DateKey) {
  const { backOn, date } = draft
  const back = date > today ? null : wayBack(draft, lists)
  if (backOn === null || back === null) return null
  const { accountId, toAccountId, name } = back
  return { accountId, toAccountId, goalId: null, name: shortName(name), startsOn: backOn }
}

/**
 * What is sent for something planned. One that repeats from a day that has come is an entry of that
 * day too, and so is one that comes back. Only for a draft that nothing is missing from.
 */
export function toItem(
  draft: Draft,
  lists: MoneyLists,
  today: DateKey,
): SaveItemInput & Pick<Item, "amount"> {
  const entry = toEntry(draft)
  const { id, kind, accountId, toAccountId, goalId, amount, categoryId, date, fills } = entry
  invariant(kind !== "back" && entry.version === 0, "a refund or an old entry that is planned")
  const isSubscription = isForSubscription(draft, lists)
  const isAhead = date > today
  const rule = ruleFor(draft.repeat, date)
  return {
    // Its first entry has the same one, in another table.
    ...{ id, version: 0, entryKind: kind, accountId, toAccountId, goalId, amount, rule },
    label: isSubscription ? "subscription" : labels[kind],
    name: nameOf(draft, lists),
    // What somebody pays back keeps the category in which it was spent.
    categoryId: draft.mode === "move" ? null : categoryId,
    startsOn: isAhead || draft.repeat === null ? date : nextAfter(date, rule, today),
    isMainIncome: false,
    trialEnds: isSubscription && draft.isTrial ? date : null,
    tracksUse: isSubscription,
    cancelUrl: (isSubscription && linkOf(draft)) || null,
    ...comesBack(draft, lists, today),
    ...(isAhead ? fills !== undefined && { fills } : { entry }),
  }
}

/** Why a day to pay somebody back cannot be planned like this. Null when it can. */
export const tooMuchPlanned = (
  draft: Draft,
  { lists, snapshot }: { lists: MoneyLists; snapshot: MoneySnapshot },
  write: (amount: Paise) => string,
): string | null =>
  draft.date > snapshot.today
    ? tooMuchText(snapshot, toItem(draft, lists, snapshot.today), write)
    : null
