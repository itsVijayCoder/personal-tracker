import { type MoneyLists, nameKey, shortName, transferName } from "@/modules/money/domain"
import {
  type Item,
  longestGap,
  occurrences,
  type Rule,
  ruleFor,
  type SaveItemInput,
} from "@/modules/timeline/domain"
import { addDays, type DateKey } from "@/shared/date"
import { invariant } from "@/shared/invariant"
import { type Draft, isForSubscription, linkOf, toEntry } from "./draft"

/** Whether it repeats or lies ahead, so that something of it is still to come. */
export const isPlanned = ({ repeat, date }: Draft, today: DateKey): boolean =>
  repeat !== null || date > today

/** The next time after its own day, today or later. */
function nextAfter(date: DateKey, rule: Rule, today: DateKey): DateKey {
  const dated = { rule, startsOn: date, endsOn: null, trialEnds: null }
  const from = date < today ? today : addDays(today, 1)
  const [next] = occurrences(dated, from, addDays(from, longestGap(rule)))
  invariant(next !== undefined, "something that repeats without a next date")
  return next
}

function nameOf(
  { mode, note, categoryId, accountId, toAccountId }: Draft,
  { accounts, people, categories }: MoneyLists,
): string {
  if (nameKey(note) !== "") return shortName(note)
  const sideOf = (id: string | null) => [...accounts, ...people].find((one) => one.id === id)
  const [from, to] = [sideOf(accountId), sideOf(toAccountId)]
  const category = categories.find(({ id }) => id === categoryId)
  return shortName(mode === "move" && from && to ? transferName(from, to) : (category?.name ?? ""))
}

const labels = { out: "bill", in: "income", move: "move" } as const satisfies Partial<
  Record<Item["entryKind"], Item["label"]>
>

/**
 * What is sent for something planned. One that repeats from a day that has come is an entry of that
 * day too. Only for a draft that nothing is missing from.
 */
export function toItem(draft: Draft, lists: MoneyLists, today: DateKey): SaveItemInput {
  const entry = toEntry(draft)
  const { id, kind, accountId, toAccountId, goalId, amount, categoryId, date } = entry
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
    startsOn: isAhead ? date : nextAfter(date, rule, today),
    isMainIncome: false,
    trialEnds: isSubscription && draft.isTrial ? date : null,
    tracksUse: isSubscription,
    cancelUrl: (isSubscription && linkOf(draft)) || null,
    ...(!isAhead && { entry }),
  }
}
