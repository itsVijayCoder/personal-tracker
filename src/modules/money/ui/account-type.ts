import type { ListedAccount, MoneyLists } from "../domain"

export const typeOf = ({ types }: MoneyLists, { typeId }: ListedAccount) =>
  types.find(({ id }) => id === typeId)
export const iconOf = (lists: MoneyLists, account: ListedAccount) =>
  typeOf(lists, account)?.icon ?? "other"
