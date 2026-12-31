import * as z from "zod"
import {
  amountInput,
  amountLimits,
  asksGoals,
  entryInput,
  entryProblems,
  isBetweenLoans,
  type MoneyLists,
  nameInput,
} from "@/modules/money/domain"
import { addMonths, dateKey, type DateKey } from "@/shared/date"
import { id } from "@/shared/id"
import type { Item } from "./item"

/** The most weeks, months or years from one time to the next. */
export const longestPause = { week: 52, month: 24, year: 10 } as const

const upTo = (most: number) => z.int().min(1).max(most)
const day = upTo(31)
const rule = z.discriminatedUnion("repeats", [
  z.strictObject({ repeats: z.literal("once") }),
  z.strictObject({ repeats: z.literal("week"), every: upTo(longestPause.week) }),
  z.strictObject({ repeats: z.literal("month"), every: upTo(longestPause.month), day }),
  z.strictObject({ repeats: z.literal("year"), every: upTo(longestPause.year), day }),
])

/** What each of them can be called. The payment of a loan is changed on its account. */
const labels: Readonly<Record<Item["entryKind"], readonly Item["label"][]>> = {
  out: ["bill", "subscription"],
  in: ["income"],
  move: ["move"],
}

/** Where a subscription is cancelled with whoever provides it. The app opens it, so only https. */
export const cancelLink = z
  .url({ protocol: /^https$/, error: "Use a link with https." })
  .max(500, "This link is too long.")

/** What repeats, or happens on a day to come, as a form sends it. A new one has version 0. */
export const itemInput = z
  .strictObject({
    id,
    version: z.int().min(0),
    entryKind: z.enum(["out", "in", "move"]),
    label: z.enum(["bill", "subscription", "income", "move"]),
    accountId: id,
    /** Where a transfer arrives. Null for everything else. */
    toAccountId: id.nullable(),
    name: nameInput,
    /** Left out, it stays what was said before, also when a part of it is paid by now. */
    amount: amountInput("Enter an amount.").optional(),
    /** What was left of a plan on the screen that leaves out the amount. A few paise can be. */
    shown: z.int().min(1).max(amountLimits.most).optional(),
    categoryId: id.nullable(),
    /** The goal that each of its entries is for. Left out, it stays what it was. */
    goalId: id.nullable().optional(),
    rule,
    /** The next day on which it happens. A change holds from there on. */
    startsOn: dateKey,
    isMainIncome: z.boolean(),
    /** Of a subscription, like the two below. Nothing is charged before this day. */
    trialEnds: dateKey.nullable(),
    tracksUse: z.boolean(),
    cancelUrl: cancelLink.nullable(),
  })
  .refine(({ entryKind, label }) => labels[entryKind].includes(label), {
    path: ["label"],
    error: "It cannot be called that.",
  })
  .refine(({ entryKind, toAccountId }) => (entryKind === "move") === (toAccountId !== null), {
    path: ["toAccountId"],
    error: "A transfer goes to another account, and nothing else does.",
  })
  .refine((one) => !one.isMainIncome || (one.entryKind === "in" && one.rule.repeats !== "once"), {
    path: ["isMainIncome"],
    error: "Only income that repeats can be your main income.",
  })
  .refine(
    (one) => !("day" in one.rule) || addMonths(one.startsOn, 0, one.rule.day) === one.startsOn,
    { path: ["startsOn"], error: "This is not one of its days." },
  )
  .refine(({ version, amount }) => version > 0 || amount !== undefined, {
    path: ["amount"],
    error: "Enter an amount.",
  })
export type ItemInput = z.infer<typeof itemInput>

/** The same, with the entry that it repeats, which is new like the item itself. */
export const saveItemInput = itemInput
  .safeExtend({
    entry: entryInput.optional(),
    /** Of something new for a day to come: whose whole amount this is, as for an entry. */
    fills: id.optional(),
    ...asksGoals,
  })
  .refine(({ version, entry }) => entry === undefined || (version === 0 && entry.version === 0), {
    path: ["entry"],
    error: "Only something new comes with its first entry.",
  })
export type SaveItemInput = z.infer<typeof saveItemInput>

/** The last day on which something can begin. One further away is a slip of the finger. */
export const lastDayAhead = (today: DateKey): DateKey => addMonths(today, 120)

/** What is wrong with it in the lists as they are now, for the form and the server alike. */
export function itemProblems(
  input: ItemInput,
  lists: Pick<MoneyLists, "accounts" | "people" | "categories" | "goals">,
  { before, today }: { before: Item | null; today: DateKey },
): Partial<Record<"startsOn" | "accountId" | "toAccountId" | "categoryId" | "goalId", string>> {
  const { entryKind: kind, accountId, toAccountId, categoryId, goalId, startsOn } = input
  // The same rules as for the entries that it will make.
  const entry = { kind, accountId, toAccountId, categoryId, goalId, date: today }
  const {
    accountId: from,
    toAccountId: to,
    categoryId: category,
    goalId: goal,
  } = entryProblems(entry, lists, {
    before,
    today,
  })
  const between = isBetweenLoans(input, lists.accounts)
    ? "Money between two loans is recorded on the day it moves."
    : undefined
  const problems = {
    startsOn:
      startsOn < today && (before?.since == null || startsOn !== before.startsOn)
        ? "This day is over. Choose today or a day to come."
        : startsOn > lastDayAhead(today)
          ? "Choose a day within the next ten years."
          : undefined,
    ...{ accountId: from, toAccountId: to ?? between, categoryId: category, goalId: goal },
  }
  return Object.fromEntries(Object.entries(problems).filter(([, problem]) => problem !== undefined))
}
