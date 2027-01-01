import {
  type AccountState,
  isLoanPayment,
  stillHappens,
  type StoredItem,
  withPlans,
} from "@/modules/timeline/domain"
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
  type GoalFacts,
  heldIn,
  isSetAside,
  type ListedAccount,
  type ListedPerson,
  type MoneyLists,
  type OwnAccount,
  setAsideFor,
  type StoredAccount,
  whatStopsClosing,
  withSums,
} from "../domain"
import { billsWaitingFor, upToDate } from "./cards"
import { plansIn, stateOf } from "./items"
import { loanIn, paymentsOf } from "./loan-payment"
import type { StoredLists } from "./ports"

/** The payment of a loan, the one that holds now or the last one there was. */
const paymentOf = (stored: StoredLists, loanId: string) => paymentsOf(stored, loanId)[0] ?? null

const touches = (
  { accountId, toAccountId }: Pick<StoredItem, "accountId" | "toAccountId">,
  id: string,
): boolean => accountId === id || toAccountId === id

/** What rests on an account, and so may keep it from being closed. */
function usesOf(
  stored: StoredLists,
  account: OwnAccount,
  balance: Paise,
  {
    spendable,
    openIds,
    today,
  }: Record<"spendable" | "openIds", ReadonlySet<string>> & { today: DateKey },
): AccountUses {
  const { id } = account
  const { accounts, cardEntries, items, settings, usedIds } = stored
  const own = paymentsOf(stored, id)
  const others = items.filter((item) => touches(item, id) && !own.includes(item))
  const open = others.filter((item) => openIds.has(item.id))
  const paidBy = accounts.filter(({ paidFromId }) => paidFromId === id)
  const loans = new Set(open.filter(isLoanPayment).map(({ toAccountId }) => toAccountId))
  return {
    balance,
    used:
      usedIds.includes(id) ||
      others.length > 0 ||
      own.length > 1 ||
      paidBy.length > 0 ||
      // What is assumed for a bill counts before the job has stored it.
      cardEntries.some((entry) => touches(entry, id)),
    isUsual: settings.payAccountId === id,
    isForIncome: settings.incomeAccountId === id,
    anotherToSpend: [...spendable].some((other) => other !== id),
    pays: [
      ...paidBy.filter(({ closedAt }) => closedAt === null),
      ...accounts.filter((one) => loans.has(one.id)),
    ].map(({ id: paidId, name }) => ({ id: paidId, name })),
    openItems: [
      ...open.filter((item) => !isLoanPayment(item)).map(({ name }) => name),
      ...billsWaitingFor(stored, (payer) => payer === id, today)
        .filter(({ card }) => card.closedAt === null)
        .map(({ card }) => `The bill of ${card.name}`),
    ],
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

/** Every account and person as they stand on a given day, in their order, closed ones too. */
export function accountStates(stored: StoredLists, today: DateKey): AccountState[] {
  const types = new Map(stored.types.map((type) => [type.id, type]))
  const checks = new Map(stored.checks.map((check) => [check.accountId, check]))
  const loanEntries = stored.loanEntries
  return stored.accounts.map((row) => {
    const { id, name, typeId } = row
    const closed = row.closedAt !== null
    const check = checks.get(id)
    invariant(check !== undefined, "an account that was never checked")
    const type = typeId === null ? null : types.get(typeId)
    invariant(type !== undefined, "an account of a type that is not there")
    const account: Account =
      type === null ? { id, name, holder: "person" } : ownAccount(stored, row, type)

    if (type === null || !behaviourOf(type.behaviour).addsInterest) {
      return { account, check, entries: [], balance: withSums(check, stored.sums), closed }
    }
    const entries = loanEntries.filter((entry) => changeOf(entry, id) !== 0)
    const balance = balanceOf(account, check, entries, today)
    return { account, check, entries, balance, closed }
  })
}

/** The accounts of what is set aside. */
export const asideIn = ({ accounts }: Pick<StoredLists, "accounts">): StoredAccount[] =>
  accounts.filter(({ behaviour }) => isSetAside(behaviour))

/** What the goals rest on. Gets what is stored with what is assumed, as every figure does. */
export function goalFacts(stored: StoredLists, today: DateKey): GoalFacts {
  const { goals, goalSums: sums, goalsCorrected: corrected } = stored
  const states = accountStates({ ...stored, accounts: asideIn(stored) }, today)
  const aside = states.map(({ account: { id }, balance }) => ({ id, balance }))
  return { goals, sums, corrected, aside }
}

/** What the screens get, on a given day. */
export function toLists(rows: StoredLists, today: DateKey): MoneyLists {
  const stored = upToDate(rows, today)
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

  const planned = stored.items
    .filter(({ status }) => status === "active")
    .map((item) => stateOf(stored, item, today))
  const open = withPlans({ items: planned, accounts: [...states.values()], ...plansIn(stored) })
  const openIds = new Set(
    open.items.filter((state) => stillHappens(state, today)).map(({ item }) => item.id),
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
    const uses = usesOf(stored, account, amount, { spendable, openIds, today })
    accounts.push({
      ...account,
      version,
      typeId,
      colour: row.colour,
      closed,
      limit: row.limit,
      payment: payment && {
        ...{ amount: payment.amount, paidFromId: payment.accountId },
        stopped: payment.status === "ended",
      },
      balance: amount,
      used: uses.used,
      stops: closed ? [] : whatStopsClosing(account, uses),
    })
  }

  const facts = goalFacts(stored, today)
  const { payAccountId, incomeAccountId, monthlyBudget } = stored.settings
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
      ({ id, version, name, kind, parentId, icon, hidden, budget, starter }) => ({
        id,
        version,
        name,
        kind,
        parentId,
        icon,
        hidden,
        budget,
        starter,
        uses:
          stored.items.filter((item) => item.categoryId === id).length + (entriesIn.get(id) ?? 0),
      }),
    ),
    words: stored.words.map(({ kind, words, categoryId }) => ({ kind, words, categoryId })),
    payAccountId,
    incomeAccountId,
    monthlyBudget,
    goals: stored.goals.map((goal) => {
      const { id, version, name, target, monthly, status } = goal
      return {
        ...{ id, version, name, target, monthly, ...heldIn(goal, facts) },
        ...{ ended: status === "ended", used: stored.usedGoalIds.includes(id) },
      }
    }),
    setAside: setAsideFor(facts),
  }
}
