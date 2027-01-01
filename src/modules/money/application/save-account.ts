import type { StoredItem } from "@/modules/timeline/domain"
import type { Change } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import { invariant } from "@/shared/invariant"
import type { Paise } from "@/shared/money"
import type { Context, UseCase } from "@/shared/use-case"
import {
  type AccountDetails,
  type AccountInput,
  accountProblems,
  type Behaviour,
  behaviourOf,
  billAtStart,
  keptBills,
  type SaveAccountInput,
  signedOpening,
  type StoredAccount,
  usualIn,
} from "../domain"
import { cardsIn, rowOfBill } from "./cards"
import { refuseOnClosedOf } from "./closed"
import { askGoalsOf } from "./goals"
import { accountStates, toLists } from "./listed"
import { paymentsOf, resumePayment, startPayment, type Terms, withTerms } from "./loan-payment"
import type { MoneyPorts, MoneyRows, StoredLists } from "./ports"
import { lastOf, named, newRow, refuseProblems, rowToSave } from "./rows"

/** Only what this behaviour asks for. A form may still hold what was typed for another type. */
const detailsFor = ({ fields }: Behaviour, details: AccountDetails): AccountDetails =>
  Object.fromEntries(Object.entries(details).filter(([name]) => fields.some((f) => f === name)))

/** What a loan costs, or null for an account that has no payment. */
function termsIn(name: string, details: AccountDetails): Terms | null {
  const { payment, paymentDay, paidFromId, rateBps = null } = details
  if (payment === undefined || paymentDay === undefined || paidFromId === undefined) return null
  return { name, amount: payment, day: paymentDay, paidFromId, rateBps }
}

/** The bill that a new card has already, if anything is owed on it. */
function firstBill(row: StoredAccount, billed: Paise, today: DateKey): Change<MoneyRows>[] {
  const { id, statementDay, dueDay } = row
  if (billed === 0 || statementDay === null || dueDay === null) return []
  const bill = billAtStart({ statementDay, dueDay }, billed, today)
  return [
    {
      op: "insert",
      table: "cardStatements",
      row: { ...newRow(), accountId: id, transactionId: null, ...bill },
    },
  ]
}

/**
 * What the last bills of a card keep of the terms that held until today, also one of which nobody
 * knows the amount: the new terms must not make a statement of a day that has passed.
 */
function billsKept(
  stored: StoredLists,
  before: StoredAccount,
  { statementDay, dueDay, paidFromId }: StoredAccount,
  today: DateKey,
): Change<MoneyRows>[] {
  const isSame =
    before.statementDay === statementDay &&
    before.dueDay === dueDay &&
    before.paidFromId === paidFromId
  const facts = cardsIn(stored, today).find(({ accountId }) => accountId === before.id)
  if (isSame || !facts || statementDay === null || dueDay === null || paidFromId === null) return []
  return keptBills(facts.bills, { statementDay, dueDay, paidFromId }, today).flatMap(
    (kept): Change<MoneyRows>[] => {
      const { statementDate } = kept
      const row = rowOfBill(stored, { cardId: before.id, statementDate }, today)
      if (row === undefined) return []
      const after = { ...row, ...kept }
      return [
        row.version === 0
          ? { op: "insert", table: "cardStatements", row: after }
          : { op: "update", table: "cardStatements", before: row, after },
      ]
    },
  )
}

/** Keeps an account chosen for paying and for income that can be spent from, if there is one. */
function choices({ settings, accounts, types }: StoredLists, saved: StoredAccount) {
  const cash = new Set(types.flatMap((type) => (type.cash ? [type.id] : [])))
  const after = [...accounts.filter(({ id }) => id !== saved.id), saved]
    .sort((a, b) => a.position - b.position)
    .flatMap(({ id, behaviour, typeId, closedAt }) =>
      behaviour === null || typeId === null
        ? []
        : [{ id, behaviour, cash: cash.has(typeId), closed: closedAt !== null }],
    )
  const usual = usualIn(after, settings)
  const isSame =
    usual.payAccountId === settings.payAccountId &&
    usual.incomeAccountId === settings.incomeAccountId
  const change: Change<MoneyRows> = {
    op: "update",
    table: "settings",
    before: settings,
    after: { ...settings, ...usual },
  }
  return isSame ? [] : [change]
}

/** The row of an account as a form has filled it in. */
function rowOf(
  stored: StoredLists,
  input: AccountInput,
  before: StoredAccount | null,
): { row: StoredAccount; behaviour: Behaviour; details: AccountDetails; terms: Terms | null } {
  const { id, typeId, colour, name } = input
  const type = stored.types.find((one) => one.id === typeId)
  invariant(type !== undefined, "a type that was there a moment ago")
  const behaviour = behaviourOf(type.behaviour)
  const details = detailsFor(behaviour, input.details)
  const terms = termsIn(name, details)
  const row: StoredAccount = {
    ...(before ?? { ...newRow(id), closedAt: null, position: lastOf(stored.accounts) }),
    ...named(name),
    holder: "me",
    typeId,
    behaviour: behaviour.id,
    colour,
    counts: details.counts ?? before?.counts ?? true,
    statementDay: details.statementDay ?? null,
    dueDay: details.dueDay ?? null,
    limit: details.limit ?? null,
    paidFromId: terms === null ? (details.paidFromId ?? null) : null,
  }
  return { row, behaviour, details, terms }
}

/** What is stored for an account that is new: what it holds, its first bill, and its payment. */
export function newAccount(
  stored: StoredLists,
  input: AccountInput,
  { today, now }: Pick<Context, "today" | "now">,
): { row: StoredAccount; changes: Change<MoneyRows>[] } {
  const { row, behaviour, details, terms } = rowOf(stored, input, null)
  const opening = {
    ...{ ...newRow(), accountId: row.id, date: today, checkedAt: now, gap: 0, ofStatement: false },
    amount: signedOpening(behaviour, input.opening ?? 0),
  }
  return {
    row,
    changes: [
      { op: "insert", table: "accounts", row },
      { op: "insert", table: "balanceChecks", row: opening },
      ...firstBill(row, details.billed ?? 0, today),
      ...(terms === null ? [] : [startPayment(row.id, terms, today)]),
    ],
  }
}

/** Whether a loan that is open owes something and has no payment that goes on. */
const isStopped = (
  stored: StoredLists,
  { id, closedAt }: StoredAccount,
  { status }: Pick<StoredItem, "status">,
  today: DateKey,
): boolean =>
  closedAt === null &&
  status === "ended" &&
  accountStates(stored, today).some(({ account, balance }) => account.id === id && balance < 0)

/** What becomes of an account that is there. */
function changedAccount(
  stored: StoredLists,
  input: AccountInput,
  before: StoredAccount,
  today: DateKey,
): { row: StoredAccount; changes: Change<MoneyRows>[] } {
  const { row, terms } = rowOf(stored, input, before)
  const [payment, ...earlier] = paymentsOf(stored, row.id)
  const paid = (): readonly Change<MoneyRows>[] => {
    if (terms === null) return []
    if (payment === undefined) return [startPayment(row.id, terms, today)]
    const payments = [payment, ...earlier] as const
    // It was stopped once nothing was owed. If something is by now, it is paid again as it says here.
    return isStopped(stored, before, payment, today)
      ? resumePayment(stored, payments, { today, terms })
      : withTerms(stored, payments, terms, today)
  }
  return {
    row,
    changes: [
      { op: "update", table: "accounts", before, after: row },
      ...billsKept(stored, before, row, today),
      ...paid(),
    ],
  }
}

/**
 * Stores a new account with what it holds, or changes one. What it holds later on is a check of its
 * own. Two devices: the second one that saves the same account is told.
 */
export const makeSaveAccount =
  ({ money, commit }: MoneyPorts): UseCase<SaveAccountInput, { changeId: string | null }> =>
  async ({ fromGoals: from, ...input }, context) => {
    const { today } = context
    const stored = await money.lists(today)
    const { before, isRepeated } = rowToSave(stored.accounts, input)
    if (isRepeated) return { changeId: null }
    refuseProblems(accountProblems(input, toLists(stored, today)))
    const { row, changes: own } =
      before === null
        ? newAccount(stored, input, context)
        : changedAccount(stored, input, before, today)
    const changes = [...own, ...choices(stored, row)]
    refuseOnClosedOf(stored, changes, today)
    // Its money is set aside from now on, or no longer.
    const kept = askGoalsOf(stored, changes, { today, from })
    return commit.commit([...changes, ...kept.changes], { label: input.name, undo: true }, context)
  }
