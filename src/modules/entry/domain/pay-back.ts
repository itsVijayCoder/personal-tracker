import { behaviourOf, type ListedPerson, type MoneyLists } from "@/modules/money/domain"
import { usualBank } from "./usual-bank"

const names = {
  theyPay: ({ name }: ListedPerson) => `${name} pays back`,
  youPay: ({ name }: ListedPerson) => `Pay ${name} back`,
}

/** What a transfer is called that makes less open with a person. Null for any other. */
export function paysBackName(
  { accountId, toAccountId }: Pick<Lent, "accountId" | "toAccountId">,
  { people }: Pick<MoneyLists, "people">,
): string | null {
  const [from, to] = [accountId, toAccountId].map((id) => people.find((one) => one.id === id))
  if (from !== undefined && to === undefined && from.balance > 0) return names.theyPay(from)
  if (to !== undefined && from === undefined && to.balance < 0) return names.youPay(to)
  return null
}

/** What the way back depends on. */
interface Lent {
  mode: string
  editing: object | null
  accountId: string | null
  toAccountId: string | null
}

/** The transfer that brings back what one lends or borrows. */
export interface WayBack {
  person: ListedPerson
  accountId: string
  toAccountId: string
  name: string
}

/**
 * How money comes back that is lent to a person or borrowed from one. Null for anything else, and
 * for what makes less open between you, as that is the way back already. Nothing comes back to a
 * card or a loan, so the usual bank takes their place.
 */
export function wayBack(
  { mode, editing, accountId, toAccountId }: Lent,
  lists: MoneyLists,
): WayBack | null {
  if (mode !== "move" || editing !== null) return null
  const personIn = (id: string | null) => lists.people.find((one) => one.id === id)
  const [from, to] = [personIn(accountId), personIn(toAccountId)]
  const own = lists.accounts.find(({ id }) => id === (from === undefined ? accountId : toAccountId))
  const person = to ?? from
  if (person === undefined || own === undefined) return null
  if (to === undefined ? person.balance > 0 : person.balance < 0) return null
  const ownId = behaviourOf(own.behaviour).owes ? usualBank(lists) : own.id
  if (ownId === null) return null
  return to === undefined
    ? { person, accountId: ownId, toAccountId: person.id, name: names.youPay(person) }
    : { person, accountId: person.id, toAccountId: ownId, name: names.theyPay(person) }
}
