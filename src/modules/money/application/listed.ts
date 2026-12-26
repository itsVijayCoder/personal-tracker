import { type AccountState, isLoanPayment, type StoredItem } from "@/modules/timeline/domain"
import { invariant } from "@/shared/invariant"
import type { DateKey } from "@/shared/date"
import type { Paise } from "@/shared/money"
import {
  type Account,
  type AccountUses,
  type AccountType,
  balanceOf,
  behaviourOf,
  changeOf,
  type Entry,
  type ListedAccount,
  type ListedPerson,
  type MoneyLists,
  type OwnAccount,
  type SeenEntry,
  type StoredAccount,
  type StoredEntry,
  whatStopsClosing,
  withSums,
} from "../domain"
import { loanIn, paymentsOf } from "./loan-payment"
import type { StoredLists } from "./ports"

/** The payment of a loan, the one that holds now or the last one there was. */
const paymentOf = (stored: StoredLists, loanId: string) => paymentsOf(stored, loanId)[0] ?? null

/** Whether an item can still happen. */
const isOpen = ({ status, endsOn }: StoredItem, today: DateKey): boolean =>
  status === "active" && (endsOn === null || endsOn >= today)

const touches = ({ accountId, toAccountId }: StoredItem, id: string): boolean =>
  accountId === id || toAccountId === id

/** What rests on an account, and so may keep it from being closed. */
function usesOf(
  stored: StoredLists,
  account: OwnAccount,
  balance: Paise,
  today: DateKey,
  spendable: ReadonlySet<string>,
): AccountUses {
  const { id } = account
  const { accounts, items, settings, usedIds } = stored
  const own = paymentsOf(stored, id)
  const others = items.filter((item) => touches(item, id) && !own.includes(item))
  const open = others.filter((item) => isOpen(item, today))
  const paidBy = accounts.filter(({ paidFromId }) => paidFromId === id)
  const loans = new Set(open.filter(isLoanPayment).map(({ toAccountId }) => toAccountId))
  return {
    balance,
    used: usedIds.includes(id) || others.length > 0 || own.length > 1 || paidBy.length > 0,
    isUsual: settings.payAccountId === id,
    isForIncome: settings.incomeAccountId === id,
    anotherToSpend: [...spendable].some((other) => other !== id),
    pays: [
      ...paidBy.filter(({ closedAt }) => closedAt === null),
      ...accounts.filter((one) => loans.has(one.id)),
    ].map(({ id: paidId, name }) => ({ id: paidId, name })),
    openItems: open.filter((item) => !isLoanPayment(item)).map(({ name }) => name),
  }
}

/** An account as the rules of money know it, put together from its row, its type and its payment. */
function ownAccount(stored: StoredLists, row: StoredAccount, type: AccountType): OwnAccount {
  const { id, name, counts, statementDay, dueDay, paidFromId } = row
  return {
    id,
    name,
    holder: "me",
    behaviour: type.behaviour,
    cash: type.cash,
    counts,
    card:
      statementDay === null || dueDay === null || paidFromId === null
        ? null
        : { statementDay, dueDay, paidFromId },
    loan: loanIn(paymentsOf(stored, id)),
  }
}

/** An entry as the rules of money know it. */
export const entryOf = (row: StoredEntry): Entry => ({ ...row, goalId: null })

/** An entry as a screen gets it, in the version that it changes. */
export function seenEntryOf(row: StoredEntry): SeenEntry {
  const { id, version, kind, accountId, toAccountId, amount, date, enteredAt, note } = row
  const { categoryId, itemId, assumed, beforeCheck, toBeforeCheck, nextBill } = row
  return {
    ...{ id, version, kind, accountId, toAccountId, amount, date, enteredAt, note },
    ...{ categoryId, goalId: null, itemId, assumed, beforeCheck, toBeforeCheck, nextBill },
  }
}

/** Every account and person as they stand on a given day, in their order, closed ones too. */
export function accountStates(stored: StoredLists, today: DateKey): AccountState[] {
  const types = new Map(stored.types.map((type) => [type.id, type]))
  const checks = new Map(stored.checks.map((check) => [check.accountId, check]))
  const loanEntries = stored.loanEntries.map(entryOf)
  return stored.accounts.map((row) => {
    const { id, name, typeId } = row
    const check = checks.get(id)
    invariant(check !== undefined, "an account that was never checked")
    const type = typeId === null ? null : types.get(typeId)
    invariant(type !== undefined, "an account of a type that is not there")
    const account: Account =
      type === null ? { id, name, holder: "person" } : ownAccount(stored, row, type)

    if (type === null || !behaviourOf(type.behaviour).addsInterest) {
      return { account, check, entries: [], balance: withSums(check, stored.sums) }
    }
    const entries = loanEntries.filter((entry) => changeOf(entry, id) !== 0)
    return { account, check, entries, balance: balanceOf(account, check, entries, today) }
  })
}

/** What the screens get, on a given day. */
export function toLists(stored: StoredLists, today: DateKey): MoneyLists {
  const types = new Map(stored.types.map((type) => [type.id, type]))
  const states = new Map(accountStates(stored, today).map((state) => [state.account.id, state]))
  const entriesIn = new Map(stored.entryUses.map((one) => [one.categoryId, one.entries]))
  const typeOf = ({ typeId }: StoredAccount): AccountType | undefined =>
    typeId === null ? undefined : types.get(typeId)
  const spendable = new Set(
    stored.accounts
      .filter((row) => {
        const type = typeOf(row)
        return row.closedAt === null && type !== undefined && behaviourOf(type.behaviour).mayCount
      })
      .map(({ id }) => id),
  )

  const accounts: ListedAccount[] = []
  const people: ListedPerson[] = []
  for (const row of stored.accounts) {
    const { id, version, typeId } = row
    const state = states.get(id)
    invariant(state !== undefined, "an account without its state")
    const { account, balance: amount } = state
    if (account.holder === "person" || typeId === null) {
      if (account.holder === "person") people.push({ ...account, version, balance: amount })
      continue
    }
    const payment = paymentOf(stored, id)
    const closed = row.closedAt !== null
    const uses = usesOf(stored, account, amount, today, spendable)
    accounts.push({
      ...account,
      version,
      typeId,
      colour: row.colour,
      closed,
      limit: row.limit,
      payment: payment && { amount: payment.amount, paidFromId: payment.accountId },
      balance: amount,
      used: uses.used,
      stops: closed ? [] : whatStopsClosing(account, uses),
    })
  }

  const { payAccountId, incomeAccountId } = stored.settings
  return {
    accounts,
    people,
    types: stored.types.map(({ id, version, name, icon, behaviour, cash }) => ({
      id,
      version,
      name,
      icon,
      behaviour,
      cash,
    })),
    categories: stored.categories.map(
      ({ id, version, name, kind, parentId, icon, hidden, starter }) => ({
        id,
        version,
        name,
        kind,
        parentId,
        icon,
        hidden,
        starter,
        uses:
          stored.items.filter((item) => item.categoryId === id).length + (entriesIn.get(id) ?? 0),
      }),
    ),
    words: stored.words.map(({ kind, words, categoryId }) => ({ kind, words, categoryId })),
    payAccountId,
    incomeAccountId,
  }
}
