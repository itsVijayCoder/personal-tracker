import { isLoanPayment } from "@/modules/timeline/domain"
import { invariant } from "@/shared/invariant"
import type { DateKey } from "@/shared/date"
import {
  type Account,
  type AccountType,
  type BalanceCheck,
  balanceOf,
  type ListedAccount,
  type ListedPerson,
  type MoneyLists,
  type OwnAccount,
  type StoredAccount,
} from "../domain"
import type { StoredLists } from "./ports"

/** The payment of a loan, the one that holds now or the last one there was. */
const paymentOf = ({ items }: Pick<StoredLists, "items">, loanId: string) =>
  items.find((item) => isLoanPayment(item) && item.toAccountId === loanId) ?? null

/** An account as the rules of money know it, put together from its row, its type and its payment. */
function ownAccount(stored: StoredLists, row: StoredAccount, type: AccountType): OwnAccount {
  const { id, name, counts, statementDay, dueDay, paidFromId, rateBps } = row
  const rule = paymentOf(stored, id)?.rule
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
    loan: rule !== undefined && "day" in rule ? { rateBps, paymentDay: rule.day } : null,
  }
}

/** What the screens get, on a given day. */
export function toLists(stored: StoredLists, today: DateKey): MoneyLists {
  const types = new Map(stored.types.map((type) => [type.id, type]))
  const checks = new Map<string, BalanceCheck>(
    stored.checks.map((check) => [check.accountId, check]),
  )
  const balance = (account: Account) => {
    const check = checks.get(account.id)
    invariant(check !== undefined, "an account that was never checked")
    return balanceOf(account, check, [], today)
  }

  const accounts: ListedAccount[] = []
  const people: ListedPerson[] = []
  for (const row of stored.accounts) {
    const { id, name, version, typeId } = row
    if (typeId === null) {
      const person = { id, name, holder: "person" } as const
      people.push({ ...person, version, balance: balance(person) })
      continue
    }
    const type = types.get(typeId)
    invariant(type !== undefined, "an account of a type that is not there")
    const account = ownAccount(stored, row, type)
    const payment = paymentOf(stored, id)
    accounts.push({
      ...account,
      version,
      typeId,
      colour: row.colour,
      closed: row.closedAt !== null,
      limit: row.limit,
      payment: payment && { amount: payment.amount, paidFromId: payment.accountId },
      balance: balance(account),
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
      }),
    ),
    payAccountId,
    incomeAccountId,
  }
}
