import * as z from "zod"
import { dateKey, type DateKey } from "@/shared/date"
import { id } from "@/shared/id"
import type { BalanceCheck } from "./balance"
import { changeOf } from "./effect"
import type { Entry } from "./entry"
import { asksGoals } from "./goal-input"
import { amountAdvice, amountLeft, amountLimits } from "./limits"
import type { ListedCategory, MoneyLists } from "./lists"
import type { StoredEntry } from "./stored"

const mostLetters = 120
const note = z
  .string()
  .transform((text) => text.normalize("NFC").trim().replace(/\s+/g, " "))
  .refine((text) => Array.from(text).length <= mostLetters, `Use ${mostLetters} letters at most.`)

/** What becomes of a bill whose entry is taken away: "It has not gone out yet" or "Skip this one". */
export const billAnswer = z.enum(["reopened", "skipped"])
export type BillAnswer = z.infer<typeof billAnswer>

/** An entry of which nobody has to have typed the amount. A new one has version 0, and names its own id. */
export const filledEntry = z
  .strictObject({
    id,
    version: z.int().min(0),
    kind: z.enum(["out", "in", "back", "move"]),
    accountId: id,
    /** Where a transfer arrives. Null for everything else. */
    toAccountId: id.nullable(),
    amount: amountLeft("Enter an amount."),
    date: dateKey,
    note,
    categoryId: id.nullable(),
    /** The goal whose money it is. Left out, it stays what it was, or is that of what it pays. */
    goalId: id.nullable().optional(),
    /** The figure that was checked on its day included it already, for `accountId`. */
    beforeCheck: z.boolean(),
    /** The same for `toAccountId`. */
    toBeforeCheck: z.boolean(),
    /** The moment of the newest check that the form knew. Nobody was asked about a later one. */
    seenCheck: z.int().min(0).optional(),
    /** Asked when an entry that paid a bill is of another kind now, or goes to another account. */
    bill: billAnswer.optional(),
    /**
     * What the amount stands for, as the app filled it in and nobody typed another: a person, a loan,
     * something planned, or the account that it goes to. When it is another one by now, it is refused.
     */
    fills: id.optional(),
    /** The items that somebody was asked about, and that it does not pay. */
    notFor: z.array(id).max(20).optional(),
    /**
     * Of a transfer to a card: the bill that somebody said it pays, by its statement day, or null
     * for none. Left out when nobody was asked, or when what was said before still holds.
     */
    paysBill: dateKey.nullable().optional(),
  })
  .refine(({ kind, toAccountId }) => kind === "move" || toAccountId === null, {
    path: ["toAccountId"],
    error: "Only a transfer goes to another account.",
  })
export type EntryInput = z.infer<typeof filledEntry>

/** Whether an amount is one that somebody may type. */
export const isEnough = ({ amount }: Pick<EntryInput, "amount">): boolean =>
  amount >= amountLimits.least
export const notEnough = `${amountAdvice["too-little"]}.`

/** Whether nobody can have typed too little. One that is changed may be stored with that, and keep it. */
export const mayBeSent = (entry: EntryInput): boolean =>
  entry.fills !== undefined || entry.version > 0 || isEnough(entry)

/** The same as a form sends it. */
export const entryInput = filledEntry.refine(mayBeSent, { path: ["amount"], error: notEnough })

/** The same as it is sent by itself. */
export const saveEntryInput = entryInput.safeExtend(asksGoals)
export type SaveEntryInput = z.infer<typeof saveEntryInput>

export type EntryField = "date" | "accountId" | "toAccountId" | "categoryId" | "goalId"

interface Known {
  /** The moment at which it is stored. */
  now: number
  /** The one that an account counts from, and for a card those that its last bills rest on. */
  checksOf: (accountId: string) => readonly Pick<BalanceCheck, "date" | "checkedAt">[]
}

/**
 * The entry that is stored for what a form sends. Somebody has looked at it, so it is not assumed any
 * more.
 *
 * One that goes to another day or account counts there from now on, as if it had just been typed:
 * the figures there were read without it. An account that stays, and of which any figure held it, goes
 * on holding it.
 */
export function entryFrom(
  input: EntryInput,
  before: Entry | null,
  { now, checksOf }: Known,
): Entry {
  const { id: own, kind, accountId, toAccountId, amount, date, note: text, categoryId } = input
  const isWhereItWas = before?.accountId === accountId && before.date === date
  const isWhereItWent = before?.toAccountId === toAccountId && before.date === date
  const isSame = isWhereItWas && isWhereItWent
  const wasHeld = (id: string) =>
    before !== null &&
    checksOf(id).some((check) => {
      return before.date === check.date && before.enteredAt <= check.checkedAt
    })
  return {
    id: own,
    kind,
    accountId,
    toAccountId,
    amount,
    date,
    enteredAt: isSame ? before.enteredAt : now,
    note: text,
    categoryId,
    goalId: input.goalId === undefined ? (before?.goalId ?? null) : input.goalId,
    itemId: before?.itemId ?? null,
    assumed: false,
    beforeCheck: input.beforeCheck || (!isSame && isWhereItWas && wasHeld(accountId)),
    toBeforeCheck:
      input.toBeforeCheck ||
      (!isSame && isWhereItWent && toAccountId !== null && wasHeld(toAccountId)),
    nextBill: isWhereItWas && before.nextBill,
    // Kept, given or asked by whoever knows the bills of the card.
    notForBill: before?.notForBill ?? false,
  }
}

const sentFields = [
  ...(["kind", "accountId", "toAccountId", "amount", "date", "categoryId"] as const),
  ...(["beforeCheck", "toBeforeCheck"] as const),
]

/** Whether an entry is stored, or was sent before, just as a form sends it. */
export const isStoredAs = (
  stored: Pick<Entry, "id" | "note" | (typeof sentFields)[number]> & Pick<EntryInput, "goalId">,
  input: EntryInput,
): boolean =>
  stored.id === input.id &&
  note.parse(stored.note) === note.parse(input.note) &&
  (input.goalId === undefined || (stored.goalId ?? null) === input.goalId) &&
  sentFields.every((field) => stored[field] === input[field])

type Way = Pick<Entry, "kind" | "accountId" | "toAccountId">

/**
 * Whether an entry can go on paying what it paid: it is of that kind still, and goes there. Any
 * account of yours can pay a bill, but what one person owes nobody else pays.
 */
export const paysTheSame = (
  before: Way,
  after: Way,
  isPerson: (accountId: string) => boolean,
): boolean =>
  before.kind === after.kind &&
  before.toAccountId === after.toAccountId &&
  (before.accountId === after.accountId ||
    !(isPerson(before.accountId) || isPerson(after.accountId)))

type Moves = Pick<Entry, "kind" | "accountId" | "toAccountId" | "amount">

/** Whether an entry goes on moving what is open with a person the way that it did. */
export const movesAlike = (
  before: Moves,
  after: Moves,
  isPerson: (accountId: string) => boolean,
): boolean =>
  [after.accountId, after.toAccountId].some(
    (id) =>
      id !== null &&
      isPerson(id) &&
      Math.sign(changeOf(before, id)) === Math.sign(changeOf(after, id)),
  )

/** The moment from which an entry pays a person, or is paid by one. Null when it does neither. */
export const personSince = (
  before: (Moves & Pick<StoredEntry, "personSince">) | null,
  after: Moves,
  { isPerson, now }: { isPerson: (accountId: string) => boolean; now: number },
): number | null =>
  !movesAlike(after, after, isPerson)
    ? null
    : before !== null && movesAlike(before, after, isPerson)
      ? before.personSince
      : now

type Lists = Pick<MoneyLists, "accounts" | "people" | "categories" | "goals">

/** What an entry has already may stay, whatever became of it since. */
type Before = Pick<Entry, "accountId" | "toAccountId" | "categoryId" | "goalId"> | null

function accountProblem(accountId: string, { accounts, people }: Lists, before: Before) {
  if (accountId === before?.accountId || accountId === before?.toAccountId) return undefined
  if (people.some((one) => one.id === accountId)) return undefined
  const account = accounts.find((one) => one.id === accountId)
  if (account === undefined) return "This account is not there any more. Choose another one."
  return account.closed ? `${account.name} is closed now. Choose another one.` : undefined
}

/** Whether it can be picked no more, itself or with its main one. */
export const isHidden = (category: ListedCategory, categories: readonly ListedCategory[]) =>
  category.hidden || categories.some(({ id, hidden }) => hidden && id === category.parentId)

function categoryProblem(
  { kind, categoryId }: Pick<EntryInput, "kind" | "categoryId">,
  { categories }: Lists,
  /** Those that may stay, though nobody can pick them any more. */
  kept: readonly (string | null | undefined)[],
) {
  // A transfer has one only to remember what somebody will pay back.
  if (categoryId === null) return kind === "move" ? undefined : "Pick a category."
  const category = categories.find((one) => one.id === categoryId)
  if (category === undefined) return "This category is not there any more. Pick another one."
  if (category.kind !== (kind === "in" ? "in" : "out")) {
    const holds = category.kind === "in" ? "income" : "expenses"
    return `${category.name} is for ${holds}. Pick another one.`
  }
  return !kept.includes(categoryId) && isHidden(category, categories)
    ? `${category.name} is hidden now. Pick another one.`
    : undefined
}

function targetProblem({ kind, accountId, toAccountId }: Placed, lists: Lists, before: Before) {
  if (kind !== "move") return undefined
  if (toAccountId === null) return "Choose where it goes."
  if (toAccountId === accountId) return "Choose two different accounts."
  return accountProblem(toAccountId, lists, before)
}

function goalProblem(
  { goalId }: Placed,
  { goals }: Lists,
  kept: readonly (string | null | undefined)[],
) {
  if (goalId == null || kept.includes(goalId)) return undefined
  const goal = goals.find(({ id }) => id === goalId)
  if (goal === undefined) return "This goal is not there any more. Pick another one."
  return goal.ended ? `${goal.name} has ended. Pick another goal.` : undefined
}

/** What an entry has that depends on the lists and the day. */
type Placed = Pick<
  EntryInput,
  "kind" | "accountId" | "toAccountId" | "categoryId" | "goalId" | "date"
>

/** What is wrong with an entry in the lists as they are now, for the form and the server alike. */
export function entryProblems(
  input: Placed,
  lists: Lists,
  {
    before,
    today,
    ofItem = null,
  }: {
    before: Before
    today: DateKey
    /** What it pays. An entry may have what that has. */
    ofItem?: Pick<Entry, "categoryId" | "goalId"> | null
  },
): Partial<Record<EntryField, string>> {
  const problems = {
    date: input.date > today ? "This day is still to come." : undefined,
    accountId: accountProblem(input.accountId, lists, before),
    toAccountId: targetProblem(input, lists, before),
    categoryId: categoryProblem(input, lists, [before?.categoryId, ofItem?.categoryId]),
    goalId: goalProblem(input, lists, [before?.goalId, ofItem?.goalId]),
  }
  return Object.fromEntries(Object.entries(problems).filter(([, problem]) => problem !== undefined))
}
