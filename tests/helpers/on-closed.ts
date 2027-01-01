import { cardBills } from "../../src/modules/money/domain"
import { openOccurrences } from "../../src/modules/timeline/domain"
import { addDays } from "../../src/shared/date"
import type { MoneyApp } from "../memory/money-app"

/**
 * What is planned and active, and leaves from or goes to an account that is closed, in words. There
 * is never anything: it would go out of that account, or into it, by itself. Worked out from what the
 * screens get, without the rule that refuses it.
 */
export async function plannedOnClosed(app: MoneyApp): Promise<string[]> {
  const { items, cards, accounts, today } = await app.snapshot()
  const closed = new Map(
    accounts.flatMap(({ account, closed }) => (closed ? [[account.id, account.name]] : [])),
  )
  if (closed.size === 0) return []
  const said = (name: string, id: string | null) => {
    const other = closed.get(id ?? "")
    return other === undefined ? [] : [`${name} and ${other}`]
  }
  const open = accounts.filter((one) => !one.closed)
  return [
    ...items
      .filter((state) => openOccurrences(state, today, addDays(today, 400)).length > 0)
      .flatMap(({ item }) => [
        ...said(item.name, item.accountId),
        ...said(item.name, item.toAccountId),
      ]),
    ...open.flatMap(({ account }) =>
      account.holder === "me" && account.card ? said(account.name, account.card.paidFromId) : [],
    ),
    ...cards
      .filter(({ accountId }) => !closed.has(accountId))
      .flatMap((facts) => cardBills(facts, today))
      .filter(({ left }) => left > 0)
      .flatMap(({ statementDate, paidFromId }) => said(`The bill of ${statementDate}`, paidFromId)),
  ]
}
