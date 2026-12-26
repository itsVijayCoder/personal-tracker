import type { DateKey } from "@/shared/date"
import { invariant } from "@/shared/invariant"
import {
  amountAdvice,
  behaviourOf,
  type Entry,
  type EntryInput,
  type EntryKind,
  isHidden,
  type ListedAccount,
  type MoneyLists,
} from "@/modules/money/domain"
import { categoryFor } from "./categories"
import {
  amountOf,
  emptyKeypad,
  type KeypadState,
  keypadOf,
  pressKey,
  type SumKey,
  type SumResult,
} from "./keypad"

/** An entry in the version that somebody has on the screen. */
export type SeenEntry = Entry & { version: number }

/** An entry while it is written, new or changed. */
export interface Draft {
  /** The entry has it from the start, so that two taps on Save store one. */
  id: string
  mode: EntryKind
  keypad: KeypadState
  note: string
  /** The category came from a word in the note, and changes with it until a person picks one. */
  noteChoseCategory: boolean
  /** The smaller one, where one was picked. */
  categoryId: string | null
  /** Where the money leaves, or arrives for income and a refund. Null when there is no account. */
  accountId: string | null
  /** A person chose the account, so another kind keeps it if it can. */
  accountChosen: boolean
  toAccountId: string | null
  /** Who pays an expense back. */
  payer: { personId: string } | null
  /** Set when it is started. It does not move on at midnight. */
  date: DateKey
  repeat: null
  /** The entry as it is stored, when one is changed. */
  editing: SeenEntry | null
}

export type DraftAction =
  | { do: "mode"; mode: EntryKind }
  | { do: "key"; key: SumKey }
  | { do: "note"; note: string }
  | { do: "category"; categoryId: string }
  | { do: "account"; accountId: string }
  | { do: "to"; accountId: string }
  | { do: "payer"; personId: string | null }
  | { do: "date"; date: DateKey }
  /** After "Save and next". */
  | { do: "next"; id: string }

/** Whether an account can stand under "Paid with", or "Into" for income. */
export function mayPay(
  mode: EntryKind,
  { behaviour, closed }: Pick<ListedAccount, "behaviour" | "closed">,
): boolean {
  const { addsInterest, owes } = behaviourOf(behaviour)
  if (closed) return false
  return mode === "out" || mode === "back" ? !addsInterest : !owes
}

/** The accounts to choose from, with the one that a changed entry has already. */
export const payingAccounts = (
  { accounts }: Pick<MoneyLists, "accounts">,
  { mode, editing }: Pick<Draft, "mode" | "editing">,
): readonly ListedAccount[] =>
  accounts.filter((account) => mayPay(mode, account) || account.id === editing?.accountId)

/** The usual account for this kind, or the first that fits when nobody chose one. */
function usualFor(mode: EntryKind, { accounts, payAccountId, incomeAccountId }: MoneyLists) {
  const usual = mode === "out" || mode === "back" ? payAccountId : incomeAccountId
  const all = accounts.filter((account) => mayPay(mode, account))
  return (all.find(({ id }) => id === usual) ?? all[0])?.id ?? null
}

const noWords: ReadonlyMap<string, string> = new Map()

/** The category that the note stands for, if it can be picked. */
function categoryIn(note: string, mode: EntryKind, { categories }: MoneyLists): string | null {
  if (mode === "move") return null
  const found = categoryFor(note, mode === "in" ? "in" : "out", noWords)
  if (found === null) return null
  const category = categories.find((one) =>
    found.of === "learned" ? one.id === found.categoryId : one.starter === found.key,
  )
  return category === undefined || isHidden(category, categories) ? null : category.id
}

function withNote(draft: Draft, note: string, lists: MoneyLists): Draft {
  if (draft.categoryId !== null && !draft.noteChoseCategory) return { ...draft, note }
  const categoryId = categoryIn(note, draft.mode, lists)
  return { ...draft, note, categoryId, noteChoseCategory: categoryId !== null }
}

/** Amount, note and day stay. The rest stays where it still means something. */
function withMode(draft: Draft, mode: EntryKind, lists: MoneyLists): Draft {
  if (mode === draft.mode) return draft
  const { accountId, accountChosen, categoryId, noteChoseCategory, payer } = draft
  const account = lists.accounts.find(({ id }) => id === accountId)
  const stays = accountChosen && account !== undefined && mayPay(mode, account)
  const kind = lists.categories.find(({ id }) => id === categoryId)?.kind
  const isRight = mode !== "move" && kind === (mode === "in" ? "in" : "out")
  const next: Draft = {
    ...draft,
    mode,
    accountId: stays ? accountId : usualFor(mode, lists),
    accountChosen: stays,
    toAccountId: null,
    payer: mode === "out" ? payer : null,
    categoryId: isRight ? categoryId : null,
    noteChoseCategory: isRight && noteChoseCategory,
  }
  return withNote(next, next.note, lists)
}

export function newDraft(
  { id, mode, today }: { id: string; mode: EntryKind; today: DateKey },
  lists: MoneyLists,
): Draft {
  return {
    id,
    mode,
    keypad: emptyKeypad,
    note: "",
    noteChoseCategory: false,
    categoryId: null,
    accountId: usualFor(mode, lists),
    accountChosen: false,
    toAccountId: null,
    payer: null,
    date: today,
    repeat: null,
    editing: null,
  }
}

/** An entry that is there already, opened to be changed. */
export function draftOf(entry: SeenEntry): Draft {
  const { id, kind, accountId, toAccountId, amount, date, note, categoryId } = entry
  // Only what somebody pays back is a transfer with a category.
  const isOwed = kind === "move" && toAccountId !== null && categoryId !== null
  return {
    id,
    mode: isOwed ? "out" : kind,
    keypad: keypadOf(amount),
    note,
    noteChoseCategory: false,
    categoryId,
    accountId,
    accountChosen: true,
    toAccountId: isOwed ? null : toAccountId,
    payer: isOwed ? { personId: toAccountId } : null,
    date,
    repeat: null,
    editing: entry,
  }
}

/** The entry after one thing was done on the screen. */
export function reduceDraft(draft: Draft, action: DraftAction, lists: MoneyLists): Draft {
  switch (action.do) {
    case "mode":
      return withMode(draft, action.mode, lists)
    case "key":
      return { ...draft, keypad: pressKey(draft.keypad, action.key) }
    case "note":
      return withNote(draft, action.note, lists)
    case "category":
      return { ...draft, categoryId: action.categoryId, noteChoseCategory: false }
    case "account":
      return { ...draft, accountId: action.accountId, accountChosen: true }
    case "to":
      return { ...draft, toAccountId: action.accountId }
    case "payer":
      return { ...draft, payer: action.personId === null ? null : { personId: action.personId } }
    case "date":
      return { ...draft, date: action.date }
    case "next": {
      const { mode, date: today, accountId, accountChosen } = draft
      return { ...newDraft({ id: action.id, mode, today }, lists), accountId, accountChosen }
    }
  }
}

const aboutAmount: Record<NonNullable<SumResult["problem"]>, string> = {
  ...amountAdvice,
  "nothing-typed": "Enter an amount",
  "divided-by-zero": "It cannot divide by zero",
  "below-zero": "This is less than zero",
}

/** Whether there is something that nobody wants to type again. */
export const isWritten = ({ keypad, note }: Draft): boolean =>
  keypad.written !== "" || note.trim() !== ""

/** What still has to be done before it can be saved, the first thing first. Null when it can be. */
export function missing(draft: Draft, lists: MoneyLists): string | null {
  const { mode, keypad, categoryId, toAccountId, editing } = draft
  const { amount, problem } = amountOf(keypad)
  if (amount === 0) return "Enter an amount"
  if (problem !== null) return aboutAmount[problem]
  if (mode !== "move") {
    const category = lists.categories.find(({ id }) => id === categoryId)
    if (category === undefined) return "Pick a category"
    // An old entry keeps one that was hidden since.
    const isKept = category.id === editing?.categoryId
    if (!isKept && isHidden(category, lists.categories)) return "Pick a category"
  }
  // A transfer can come from anybody, all others from what the picker offers.
  const people = mode === "move" ? [...lists.accounts, ...lists.people] : []
  const payers = [...payingAccounts(lists, draft), ...people]
  if (!payers.some(({ id }) => id === draft.accountId)) return "Choose an account"
  return mode === "move" && toAccountId === null ? "Choose where it goes" : null
}

/** What is sent to be stored. Only for a draft that nothing is missing from. */
export function toEntry(draft: Draft): EntryInput {
  const { id, mode, keypad, note, categoryId, accountId, toAccountId, payer, date, editing } = draft
  const { amount } = amountOf(keypad)
  invariant(amount !== null && accountId !== null, "an entry that is saved before it is complete")
  const isOwed = mode === "out" && payer !== null
  return {
    id,
    version: editing?.version ?? 0,
    kind: isOwed ? "move" : mode,
    accountId,
    toAccountId: isOwed ? payer.personId : mode === "move" ? toAccountId : null,
    amount,
    date,
    note,
    categoryId: mode === "move" ? null : categoryId,
  }
}
