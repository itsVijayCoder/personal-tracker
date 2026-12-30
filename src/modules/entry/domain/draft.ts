import { addMonths, type DateKey } from "@/shared/date"
import { invariant } from "@/shared/invariant"
import {
  amountAdvice,
  behaviourOf,
  type EntryInput,
  type EntryKind,
  entryFrom,
  isHidden,
  mayHaveGoal,
  isStoredAs,
  type ListedAccount,
  type ListedPerson,
  type MoneyLists,
  type OftenBought,
  type SeenEntry,
} from "@/modules/money/domain"
import {
  amountDue,
  cappedBy,
  cancelLink,
  knownFrom,
  type MoneySnapshot,
  type Repeat,
} from "@/modules/timeline/domain"
import type { Paise } from "@/shared/money"
import { categoryMeant } from "./categories"
import {
  amountOf,
  emptyKeypad,
  type KeypadState,
  keypadOf,
  pressKey,
  type SumKey,
  type SumResult,
} from "./keypad"
import { type BillOffer, billsOn, type SaidOfBills, toPay, withSaid } from "./bill-offers"
import type { Match, Opened } from "./match-items"
import { wayBack } from "./pay-back"
import type { Shortcut } from "./shortcuts"

/** All that a card owes, or what is left on one of its bills. */
interface CardDebt {
  cardId: string
  statementDate: DateKey | null
  /** The bill that the screen was opened to pay, if that was one. */
  opened: DateKey | null
}

/** All that is open with a person, what is left of a plan with them, or all that a loan owes. */
interface OpenDebt {
  /** The person, the plan or the loan. */
  openId: string
  /** What the app took as paid, where somebody said that this is that payment. It is not left then. */
  instead?: Paise
  /** The note that came with it. */
  note: string
}

/** An entry while it is written, new or changed. */
export interface Draft {
  /** The entry has it from the start, so that two taps on Save store one. */
  id: string
  mode: EntryKind
  keypad: KeypadState
  /** The amount came from what is stored, and not from the keys. */
  filled: boolean
  /** The debt that the amount is. It follows the figures until somebody types another. */
  paysOff: CardDebt | OpenDebt | null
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
  /** The goal whose money it is, where it changes what is set aside. */
  goalId: string | null
  /** Somebody picked it, or picked none. Until then it is that of what the entry pays. */
  goalChosen: boolean
  /** Set when an expense will be paid back, with nobody until one is chosen. */
  payer: { personId: string | null } | null
  /** What was answered to "Was this before you checked?", for each side. No until somebody says so. */
  beforeCheck: boolean
  toBeforeCheck: boolean
  /** Set when it is started. It does not move on at midnight. */
  date: DateKey
  /** How often it comes again, counted from its day. */
  repeat: Repeat | null
  /** The day on which what is lent or borrowed is to be paid back. */
  backOn: DateKey | null
  /** The item that somebody said it pays, and those that it does not. */
  pays: string | null
  notFor: readonly string[]
  /**
   * The date of an item that the screen was opened for, and the note that came with it. That date is
   * asked about first, whatever is typed. `fills` until another amount than that of the date is there.
   */
  openedFor: (Opened & { note: string; fills: boolean }) | null
  bills: SaidOfBills
  /** Nothing is charged before `date`. Of a subscription, like the link where it is cancelled. */
  isTrial: boolean
  cancelUrl: string
  /** The entry as it is stored, when one is changed. */
  editing: SeenEntry | null
}

/** The debt of a card that the amount is. Null for that of a person, and for any other amount. */
export const cardPaid = ({ paysOff }: Pick<Draft, "paysOff">): CardDebt | null =>
  paysOff !== null && "cardId" in paysOff ? paysOff : null

/** The same for any other debt. */
export const openPaid = ({ paysOff }: Pick<Draft, "paysOff">): OpenDebt | null =>
  paysOff !== null && "openId" in paysOff ? paysOff : null

export type DraftAction =
  | { do: "mode"; mode: EntryKind }
  /** `afresh` starts again, for an amount that was filled in and cannot be seen. */
  | { do: "key"; key: SumKey; afresh?: boolean }
  | { do: "note"; note: string }
  | { do: "category"; categoryId: string }
  | { do: "account"; accountId: string }
  | { do: "to"; accountId: string | null }
  | { do: "swap" }
  | { do: "goal"; goalId: string | null }
  | { do: "shortcut"; shortcut: Shortcut }
  | { do: "payer"; payer: Draft["payer"] }
  | { do: "date"; date: DateKey }
  | { do: "repeat"; repeat: Repeat | null }
  | { do: "backOn"; backOn: DateKey | null }
  /** The answer to "This is your rent". */
  | { do: "pays"; match: Match; is: boolean }
  | { do: "paysBill"; offer: Pick<BillOffer, "cardId" | "bill" | "during">; is: boolean }
  /** A trial ends a month from now, unless a day to come was chosen already. */
  | { do: "trial"; is: boolean; today: DateKey }
  | { do: "cancelUrl"; text: string }
  | { do: "beforeCheck"; side: "from" | "to"; is: boolean }
  | { do: "again"; entry: OftenBought }
  /** After "Save and next". It keeps the day, unless that was the end of a trial. */
  | { do: "next"; id: string; today: DateKey }

/** Whether an account can stand under "Paid with", or "Into" for income. */
export function mayPay(
  mode: EntryKind,
  { behaviour, closed }: Pick<ListedAccount, "behaviour" | "closed">,
): boolean {
  const { addsInterest, owes } = behaviourOf(behaviour)
  if (closed) return false
  return mode === "out" || mode === "back" ? !addsInterest : !owes
}

export interface Choices {
  accounts: readonly ListedAccount[]
  people: readonly ListedPerson[]
}

/**
 * What can stand on one side of an entry, with what a changed one has already. Only a transfer goes
 * to somebody or comes from them, and never to where it came from.
 */
export function choicesFor(
  side: "from" | "to",
  { mode, editing, accountId, toAccountId }: Draft,
  { accounts, people }: Pick<MoneyLists, "accounts" | "people">,
): Choices {
  const isKept = ({ id }: { id: string }) =>
    editing !== null && (id === editing.accountId || id === editing.toAccountId)
  if (mode !== "move") {
    return {
      accounts: accounts.filter((account) => mayPay(mode, account) || isKept(account)),
      people: people.filter(({ id }) => id === editing?.accountId),
    }
  }
  const other = side === "from" ? toAccountId : accountId
  const isFree = ({ id }: { id: string }) => id !== other
  return {
    accounts: accounts.filter((one) => isFree(one) && (!one.closed || isKept(one))),
    people: people.filter(isFree),
  }
}

const canStand = (side: "from" | "to", id: string | null, draft: Draft, lists: MoneyLists) => {
  const { accounts, people } = choicesFor(side, draft, lists)
  return [...accounts, ...people].some((one) => one.id === id)
}

/** The usual account for this kind, or the first that fits when nobody chose one. */
function usualFor(mode: EntryKind, { accounts, payAccountId, incomeAccountId }: MoneyLists) {
  const usual = mode === "out" || mode === "back" ? payAccountId : incomeAccountId
  const all = accounts.filter((account) => mayPay(mode, account))
  return (all.find(({ id }) => id === usual) ?? all[0])?.id ?? null
}

/** The category that the note stands for, if it can be picked. */
function categoryIn(note: string, mode: EntryKind, lists: MoneyLists): string | null {
  if (mode === "move") return null
  const id = categoryMeant(note, mode === "in" ? "in" : "out", lists)
  const category = lists.categories.find((one) => one.id === id)
  return category === undefined || isHidden(category, lists.categories) ? null : category.id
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
    repeat: null,
    categoryId: isRight ? categoryId : null,
    noteChoseCategory: isRight && noteChoseCategory,
  }
  return withNote(next, next.note, lists)
}

/** One account cannot be on both sides, so the other side takes the one that was here. */
function withSide(draft: Draft, side: "from" | "to", id: string | null): Draft {
  const { accountId: from, toAccountId: to } = draft
  const isOther = id !== null && id === (side === "from" ? to : from)
  if (side === "to") {
    return { ...draft, toAccountId: id, ...(isOther && { accountId: to }) }
  }
  return { ...draft, accountId: id, accountChosen: true, ...(isOther && { toAccountId: from }) }
}

function withShortcut(draft: Draft, { kind, fromId, toId }: Shortcut): Draft {
  const { keypad, filled, accountId, editing } = draft
  const paysOff =
    kind === "pay" && toId !== null ? { cardId: toId, statementDate: null, opened: null } : null
  // An entry that is changed keeps its amount: the balance holds it already, so what would be owed
  // without it is not known. The same shortcut again leaves the amount that it stands for.
  const isFree =
    editing === null &&
    (filled || keypad.written === "") &&
    (paysOff === null || paysOff.cardId !== cardPaid(draft)?.cardId)
  return {
    ...draft,
    accountId: fromId ?? (accountId === toId ? null : accountId),
    accountChosen: false,
    toAccountId: toId,
    ...(isFree && { keypad: emptyKeypad, filled: false, paysOff }),
  }
}

interface Figures {
  lists: Pick<MoneyLists, "accounts">
  snapshot: MoneySnapshot
}

/** Whether the amount stands for what the date takes that the screen was opened for. */
export const isAsExpected = ({
  openedFor,
  filled,
  mode,
  toAccountId,
  notFor,
  editing,
}: Draft): boolean =>
  openedFor?.fills === true &&
  filled &&
  editing === null &&
  mode === openedFor.kind &&
  toAccountId === openedFor.toAccountId &&
  !notFor.includes(openedFor.itemId)

/** Whether nobody typed the amount: it is what the date takes, or what is left of a debt or a bill. */
export const isFilledIn = (draft: Draft): boolean => {
  const { filled, paysOff } = draft
  const isOfDebt = paysOff !== null && ("openId" in paysOff || paysOff.statementDate !== null)
  return isAsExpected(draft) || (filled && isOfDebt)
}

/** What the amount comes to. What is left of a debt can be less than anybody may type. */
export function amountIn(draft: Draft): SumResult {
  const sum = amountOf(draft.keypad)
  // One that was so little when it was stored may stay so.
  const isLeft = sum.amount === draft.editing?.amount || isFilledIn(draft)
  return isLeft && sum.problem === "too-little" && sum.amount > 0 ? { ...sum, problem: null } : sum
}

/** What is really paid of an amount: no more than is owed on the loan that it goes to. */
function paidOf(amount: Paise, draft: Draft, snapshot: MoneySnapshot): Paise {
  const { mode, accountId, date } = draft
  if (amount === 0 || accountId === null || mode !== "move" || date > snapshot.today) return amount
  const filled = toEntry({ ...draft, keypad: keypadOf(amount) })
  return cappedBy(snapshot, entryFrom(filled, null, knownFrom(snapshot))).amount
}

function withDue(draft: Draft, snapshot: MoneySnapshot | undefined): Draft {
  const { openedFor } = draft
  if (openedFor === null || !snapshot || !isAsExpected(draft)) return draft
  const item = snapshot.items.find((one) => one.item.id === openedFor.itemId)?.item
  // What is owed now is what was left after a payment that the figure had already.
  const due = (draft.toBeforeCheck && item?.amount) || amountDue(snapshot, openedFor)
  return due === null ? draft : { ...draft, keypad: keypadOf(paidOf(due, draft, snapshot) || due) }
}

/**
 * Fills in what is owed now, where the amount stands for that. Gets no figures while they may have
 * changed since they were read, and then there is no amount for a debt.
 */
export function withDebt(draft: Draft, figures: Figures | null): Draft {
  const { paysOff } = draft
  if (paysOff === null) return withDue(draft, figures?.snapshot)
  const owed =
    figures === null
      ? 0
      : "cardId" in paysOff
        ? debtOf(paysOff, figures)
        : openOf(paysOff, draft, figures.snapshot)
  const isInstead = openPaid(draft)?.instead !== undefined
  const paid =
    figures === null || owed <= 0 ? 0 : isInstead ? owed : paidOf(owed, draft, figures.snapshot)
  return { ...draft, keypad: paid > 0 ? keypadOf(paid) : emptyKeypad, filled: paid > 0 }
}

/** What is still to be paid back, the way that the draft goes. */
function openOf(
  { openId, instead }: OpenDebt,
  { accountId }: Draft,
  { items, accounts }: MoneySnapshot,
): Paise {
  if (instead !== undefined) return instead
  const balance = accounts.find(({ account }) => account.id === openId)?.balance
  if (balance !== undefined) return accountId === openId ? balance : 0 - balance
  return items.find(({ item }) => item.id === openId)?.item.amount ?? 0
}

function debtOf(
  { cardId, statementDate }: Omit<CardDebt, "opened">,
  { lists, snapshot }: Figures,
): Paise {
  if (statementDate !== null) {
    const bill = billsOn(snapshot, cardId).find((one) => one.statementDate === statementDate)
    return bill === undefined ? 0 : toPay(bill)
  }
  return 0 - (lists.accounts.find(({ id }) => id === cardId)?.balance ?? 0)
}

/** A yes takes the place of any other answer. What somebody plans anew is not what they pay. */
function withAnswer(draft: Draft, { id, replaces }: Match, is: boolean): Draft {
  const notFor = draft.notFor.filter((one) => one !== id)
  const debt = openPaid(draft)
  const [assumed] = is ? replaces : []
  return {
    ...draft,
    ...(debt && {
      paysOff: {
        ...{ openId: debt.openId, note: debt.note },
        ...(assumed && { instead: assumed.amount }),
      },
    }),
    ...(is ? { pays: id, notFor, repeat: null, backOn: null } : { notFor: [...notFor, id] }),
    ...(!is && draft.pays === id && { pays: null }),
  }
}

/**
 * An amount that was filled in for the card is then that of the bill. Without it, that of the bill
 * that was opened to be paid, or all that is owed.
 */
function withBillAnswer(
  draft: Draft,
  offer: Pick<BillOffer, "cardId" | "bill" | "during">,
  is: boolean,
): Draft {
  const { cardId, bill } = offer
  const { statementDate } = bill
  const paysOff = cardPaid(draft)
  const opened = paysOff?.opened === statementDate ? null : (paysOff?.opened ?? null)
  const isFilled = is || paysOff?.statementDate === statementDate
  return {
    ...draft,
    bills: withSaid(draft.bills, offer, is),
    ...(paysOff?.cardId === cardId &&
      isFilled && { paysOff: { ...paysOff, statementDate: is ? statementDate : opened } }),
  }
}

/** What every entry that is not stored yet starts with. */
const unsaid = {
  ...{ repeat: null, backOn: null, pays: null, notFor: [], openedFor: null, bills: {} },
  ...{ isTrial: false, cancelUrl: "", editing: null },
} satisfies Partial<Draft>

/** Nothing but its day and its account, for what fills in the rest. */
export function blankDraft({
  today,
  ...known
}: Pick<Draft, "id" | "mode" | "accountId"> & { today: DateKey }): Draft {
  return {
    ...known,
    keypad: emptyKeypad,
    filled: false,
    paysOff: null,
    note: "",
    noteChoseCategory: false,
    categoryId: null,
    accountChosen: false,
    toAccountId: null,
    goalId: null,
    goalChosen: false,
    payer: null,
    beforeCheck: false,
    toBeforeCheck: false,
    date: today,
    ...unsaid,
  }
}

export const newDraft = (
  about: { id: string; mode: EntryKind; today: DateKey },
  lists: MoneyLists,
): Draft => blankDraft({ ...about, accountId: usualFor(about.mode, lists) })

/** An entry that is there already, opened to be changed. */
export function draftOf(entry: SeenEntry): Draft {
  const { id, kind, accountId, toAccountId, goalId, amount, date, note, categoryId } = entry
  const { beforeCheck, toBeforeCheck } = entry
  // Only what somebody pays back is a transfer with a category.
  const isOwed = kind === "move" && toAccountId !== null && categoryId !== null
  return {
    id,
    mode: isOwed ? "out" : kind,
    keypad: keypadOf(amount),
    filled: true,
    paysOff: null,
    note,
    noteChoseCategory: false,
    categoryId,
    accountId,
    accountChosen: true,
    toAccountId: isOwed ? null : toAccountId,
    goalId,
    goalChosen: goalId !== null,
    payer: isOwed ? { personId: toAccountId } : null,
    beforeCheck,
    toBeforeCheck,
    date,
    ...unsaid,
    editing: entry,
  }
}

/** Where it arrives, whoever or whatever that is. */
export const goalOf = ({ mode, toAccountId, payer }: Draft): string | null =>
  mode === "move" ? toAccountId : mode === "out" ? (payer?.personId ?? null) : null

/** An answer about a check was given for one account and one day, and is not one for another. */
function withAnswers(before: Draft, after: Draft): Draft {
  const { editing } = after
  const isSameDay = before.date === after.date
  const wasAsIs = editing?.date === after.date
  const isFromSame = isSameDay && before.accountId === after.accountId
  const isToSame = isSameDay && goalOf(before) === goalOf(after)
  return {
    ...after,
    beforeCheck: isFromSame
      ? after.beforeCheck
      : wasAsIs && editing.accountId === after.accountId && editing.beforeCheck,
    toBeforeCheck: isToSame
      ? after.toBeforeCheck
      : wasAsIs && editing.toAccountId === goalOf(after) && editing.toBeforeCheck,
  }
}

/** What was bought before, bought again. Its account is only taken if it can still pay. */
function withAgain(draft: Draft, again: OftenBought, lists: MoneyLists): Draft {
  const account = lists.accounts.find(({ id }) => id === again.accountId)
  return {
    ...draft,
    keypad: keypadOf(again.amount),
    filled: true,
    paysOff: null,
    note: again.note,
    categoryId: again.categoryId,
    noteChoseCategory: false,
    ...(account && mayPay("out", account) && { accountId: account.id, accountChosen: true }),
  }
}

/** An amount that was filled in for a debt stays, but stands for nothing once it goes elsewhere. */
function withoutDebt(before: Draft, after: Draft, { people }: Pick<MoneyLists, "people">): Draft {
  const { paysOff } = after
  if (paysOff === null) return after
  const waysOf = ({ mode, accountId, toAccountId }: Draft) =>
    [
      mode,
      ...[accountId, toAccountId].map((id) =>
        id === openPaid(before)?.openId || people.some((one) => one.id === id)
          ? id
          : "one of yours",
      ),
    ].join()
  const isStill =
    "cardId" in paysOff ? goalOf(after) === paysOff.cardId : waysOf(before) === waysOf(after)
  return isStill ? after : { ...after, paysOff: null }
}

/** An amount that came another way, such as with something bought again, is not that of the date. */
const withoutDue = (before: Draft, after: Draft): Draft =>
  after.openedFor === null || after.keypad === before.keypad
    ? after
    : { ...after, openedFor: { ...after.openedFor, fills: false } }

/** Whether a goal can be named. Lent money is of none, unless it leaves the savings. */
export const mayNameGoal = (draft: Draft, { accounts }: Pick<MoneyLists, "accounts">): boolean =>
  mayHaveGoal({ accountId: draft.accountId, toAccountId: goalOf(draft) }, accounts)

/** The goals that an entry can be for. One that has ended stays with an entry that it has. */
export const goalsFor = (
  draft: Draft,
  lists: Pick<MoneyLists, "accounts" | "goals">,
): MoneyLists["goals"] =>
  mayNameGoal(draft, lists)
    ? lists.goals.filter(({ id, ended }) => !ended || id === draft.goalId)
    : []

/** What moves between other accounts by now is of no goal. */
const withoutGoal = (draft: Draft, lists: MoneyLists): Draft =>
  (draft.goalId === null && !draft.goalChosen) || mayNameGoal(draft, lists)
    ? draft
    : { ...draft, goalId: null, goalChosen: false }

/** Nothing comes back of what is not lent any more. */
const withoutBack = (draft: Draft, lists: MoneyLists): Draft =>
  draft.backOn === null || wayBack(draft, lists) !== null ? draft : { ...draft, backOn: null }

/** The entry after one thing was done on the screen. */
export const reduceDraft = (draft: Draft, action: DraftAction, lists: MoneyLists): Draft =>
  withoutBack(
    withoutGoal(
      withoutDue(
        draft,
        withoutDebt(draft, withAnswers(draft, reduce(draft, action, lists)), lists),
      ),
      lists,
    ),
    lists,
  )

function reduce(draft: Draft, action: DraftAction, lists: MoneyLists): Draft {
  switch (action.do) {
    case "mode":
      return withMode(draft, action.mode, lists)
    case "key": {
      const keypad = action.afresh === true ? emptyKeypad : draft.keypad
      return { ...draft, keypad: pressKey(keypad, action.key), filled: false, paysOff: null }
    }
    case "note":
      return withNote(draft, action.note, lists)
    case "category":
      return { ...draft, categoryId: action.categoryId, noteChoseCategory: false }
    case "account":
      return withSide(draft, "from", action.accountId)
    case "to":
      return withSide(draft, "to", action.accountId)
    case "swap":
      return draft.toAccountId === null ? draft : withSide(draft, "from", draft.toAccountId)
    case "goal":
      return { ...draft, goalId: action.goalId, goalChosen: true }
    case "shortcut":
      return withShortcut(draft, action.shortcut)
    case "payer":
      return { ...draft, payer: action.payer }
    case "date":
      return { ...draft, date: action.date }
    case "repeat":
      // What it pays is asked again, as something new was meant once it repeats.
      return {
        ...draft,
        repeat: action.repeat,
        ...(action.repeat !== null && { pays: null, backOn: null }),
      }
    case "backOn":
      return {
        ...draft,
        backOn: action.backOn,
        ...(action.backOn !== null && { pays: null, repeat: null }),
      }
    case "pays":
      return withAnswer(draft, action.match, action.is)
    case "paysBill":
      return withBillAnswer(draft, action.offer, action.is)
    case "trial": {
      const isAhead = draft.date > action.today
      const date = action.is && !isAhead ? addMonths(action.today, 1) : draft.date
      return { ...draft, isTrial: action.is, date }
    }
    case "cancelUrl":
      return { ...draft, cancelUrl: action.text }
    case "beforeCheck":
      return { ...draft, [action.side === "from" ? "beforeCheck" : "toBeforeCheck"]: action.is }
    case "again":
      return withAgain(draft, action.entry, lists)
    case "next": {
      const { mode, accountId, accountChosen } = draft
      const isEndOfTrial = draft.isTrial && isForSubscription(draft, lists)
      const today = isEndOfTrial ? action.today : draft.date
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

/** Whether an entry is to become something else than it was when it was opened. */
function isChanged(draft: Draft, entry: SeenEntry): boolean {
  const before = draftOf(entry)
  const fields = [
    ...(["mode", "note", "categoryId", "accountId", "toAccountId", "goalId", "date"] as const),
    ...(["beforeCheck", "toBeforeCheck"] as const),
  ]
  return (
    amountOf(draft.keypad).amount !== entry.amount ||
    draft.payer?.personId !== before.payer?.personId ||
    Object.keys(draft.bills).length > 0 ||
    fields.some((field) => draft[field] !== before[field])
  )
}

/** Whether there is something that nobody wants to type again. */
export function isWritten(draft: Draft): boolean {
  const { editing, keypad, filled, openedFor } = draft
  if (editing !== null) return isChanged(draft, editing)
  const came = (openPaid(draft) ?? openedFor)?.note
  return (keypad.written !== "" && !filled) || !["", came].includes(draft.note.trim())
}

/** Nobody knows a refund before it is there, and an entry that is stored has happened. */
export const mayPlan = ({ mode, editing }: Draft): boolean => mode !== "back" && editing === null

/** Whether it repeats, comes back or lies ahead, so that something of it is still to come. */
export const isPlanned = ({ repeat, backOn, date }: Draft, today: DateKey): boolean =>
  repeat !== null || backOn !== null || date > today

/** What still has to be done before it can be saved, the first thing first. Null when it can be. */
export function missing(draft: Draft, lists: MoneyLists, today: DateKey): string | null {
  const { mode, categoryId, accountId, toAccountId, payer, date, editing } = draft
  const { backOn } = draft
  // What is planned is typed like any other amount, however little is owed now.
  const isAhead = mayPlan(draft) && isPlanned(draft, today)
  const { amount, problem } = isAhead ? amountOf(draft.keypad) : amountIn(draft)
  if (amount === 0) return "Enter an amount"
  if (problem !== null) return aboutAmount[problem]
  if (mode !== "move") {
    const category = lists.categories.find(({ id }) => id === categoryId)
    if (category === undefined) return "Pick a category"
    // An old entry keeps one that was hidden since.
    const isKept = category.id === editing?.categoryId
    if (!isKept && isHidden(category, lists.categories)) return "Pick a category"
  }
  if (!canStand("from", accountId, draft, lists)) {
    return mode === "move" ? "Choose where it comes from" : "Choose an account"
  }
  if (mode === "move" && !canStand("to", toAccountId, draft, lists)) return "Choose where it goes"
  const isPaidBack = payer === null || lists.people.some(({ id }) => id === payer.personId)
  if (mode === "out" && !isPaidBack) return "Choose who pays"
  if (date > today && !mayPlan(draft)) return "Choose a day that has come"
  if (backOn !== null && date <= today && backOn <= today) return "Choose a later day to pay back"
  if (!isForSubscription(draft, lists)) return null
  if (draft.isTrial && date <= today) return "Choose when the trial ends"
  return linkOf(draft) === undefined ? "Check the link" : null
}

/** Whether it is one of the subscriptions, which can have a trial and are cancelled somewhere. */
export function isForSubscription(
  { mode, repeat, categoryId, payer }: Draft,
  { categories }: Pick<MoneyLists, "categories">,
): boolean {
  if (mode !== "out" || repeat === null || payer !== null) return false
  const category = categories.find(({ id }) => id === categoryId)
  const main = categories.find(({ id }) => id === category?.parentId) ?? category
  return main?.starter === "subscriptions"
}

/** The link that was typed, null for none, and undefined for one that nobody should open. */
export function linkOf({ cancelUrl }: Pick<Draft, "cancelUrl">): string | null | undefined {
  const text = cancelUrl.trim()
  return text === "" ? null : cancelLink.safeParse(text).data
}

/** What it is stored as. What somebody pays back is money lent to them. */
export const kindOf = ({ mode, payer }: Pick<Draft, "mode" | "payer">): EntryKind =>
  mode === "out" && payer !== null ? "move" : mode

/** What is sent to be stored. Only for a draft that nothing is missing from. */
export function toEntry(draft: Draft): EntryInput {
  const { id, mode, keypad, note, categoryId, accountId, toAccountId, payer, date, editing } = draft
  const { beforeCheck, toBeforeCheck, notFor, goalId } = draft
  const debt = openPaid(draft)
  const { amount } = amountOf(keypad)
  invariant(amount !== null && accountId !== null, "an entry that is saved before it is complete")
  const isOwed = mode === "out" && payer !== null
  return {
    id,
    version: editing?.version ?? 0,
    kind: kindOf(draft),
    accountId,
    toAccountId: isOwed ? payer.personId : mode === "move" ? toAccountId : null,
    amount,
    date,
    note,
    categoryId: mode === "move" ? null : categoryId,
    goalId,
    beforeCheck,
    toBeforeCheck,
    ...(notFor.length > 0 && { notFor: [...notFor] }),
    ...(debt !== null && debt.instead === undefined && { fills: debt.openId }),
  }
}

/**
 * The draft to go on with when it was sent before and no answer came. Gets what is stored now. If
 * that is what was sent, the next try is a change of it and not something new, and the amount is
 * what was paid.
 */
export function afterNoAnswer(draft: Draft, sent: EntryInput, stored: SeenEntry | null): Draft {
  // The server may know better what a check included.
  const { beforeCheck, toBeforeCheck } = sent
  const isOurs =
    stored !== null &&
    stored.version === sent.version + 1 &&
    isStoredAs({ ...stored, beforeCheck, toBeforeCheck }, sent)
  if (!isOurs) return draft
  const editing = isStoredAs(stored, toEntry(draft)) ? draft.editing : stored
  return { ...draft, editing, paysOff: null }
}
