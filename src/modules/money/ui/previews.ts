import {
  type AccountInput,
  alwaysStays,
  behaviourOf,
  type BudgetInput,
  type CategoryInput,
  inOrder,
  isUsedCategory,
  type ListedAccount,
  type ListedCategory,
  type MoneyLists,
  type PersonInput,
  type ReorderInput,
  signedOpening,
  smallerOf,
  type TypeInput,
  usualIn,
} from "../domain"

/* The lists as they will be, shown until the server has answered. */

interface Seen {
  id: string
  version: number
}

/** The row in its place, or at the end if it is new. */
const withRow = <Row extends { id: string }>(rows: readonly Row[], row: Row): readonly Row[] =>
  rows.some(({ id }) => id === row.id)
    ? rows.map((one) => (one.id === row.id ? row : one))
    : [...rows, row]

const without = <Row extends { id: string }>(rows: readonly Row[], gone: string): readonly Row[] =>
  rows.filter(({ id }) => id !== gone)

const unknown = { since: null, earlier: [] }

export function withAccount(lists: MoneyLists, input: AccountInput): MoneyLists {
  const { id, version, name, typeId, colour, opening, details } = input
  const type = lists.types.find((one) => one.id === typeId)
  if (type === undefined) return lists
  const before = lists.accounts.find((one) => one.id === id)
  const { statementDay, dueDay, paidFromId, limit, rateBps, payment, paymentDay } = details
  const account: ListedAccount = {
    ...(before ?? {
      balance: signedOpening(behaviourOf(type.behaviour), opening ?? 0),
      closed: false,
      used: false,
      stops: [],
    }),
    id,
    version: version + 1,
    holder: "me",
    name,
    typeId,
    colour,
    behaviour: type.behaviour,
    cash: type.cash,
    counts: details.counts ?? before?.counts ?? true,
    limit: limit ?? null,
    card:
      statementDay === undefined || dueDay === undefined || paidFromId === undefined
        ? null
        : { statementDay, dueDay, paidFromId },
    // Since when the terms hold is the server's to work out. No screen shows it.
    loan:
      paymentDay === undefined
        ? null
        : { ...(before?.loan ?? unknown), rateBps: rateBps ?? null, paymentDay },
    payment:
      payment === undefined || paidFromId === undefined ? null : { amount: payment, paidFromId },
  }
  const accounts = withRow(lists.accounts, account)
  return { ...lists, accounts, ...usualIn(accounts, lists) }
}

export function withoutAccount(
  lists: MoneyLists,
  { id, insteadId }: Seen & { insteadId: string | null },
): MoneyLists {
  const { accounts, payAccountId, incomeAccountId } = lists
  const account = accounts.find((one) => one.id === id)
  if (account === undefined) return lists
  const closed = { ...account, version: account.version + 1, closed: true, stops: [] }
  return {
    ...lists,
    accounts: account.used ? withRow(accounts, closed) : without(accounts, id),
    payAccountId: payAccountId === id ? insteadId : payAccountId,
    incomeAccountId: incomeAccountId === id ? insteadId : incomeAccountId,
  }
}

export const withAccountAgain = (lists: MoneyLists, { id }: Seen): MoneyLists => ({
  ...lists,
  accounts: lists.accounts.map((one) =>
    one.id === id ? { ...one, version: one.version + 1, closed: false } : one,
  ),
})

export const withPerson = (lists: MoneyLists, { id, name }: PersonInput): MoneyLists => ({
  ...lists,
  people: withRow(lists.people, { id, version: 1, name, holder: "person", balance: 0 }),
})

export function withType(lists: MoneyLists, input: TypeInput): MoneyLists {
  const before = lists.types.find(({ id }) => id === input.id)
  const type = { ...input, version: input.version + 1, cash: before?.cash ?? false }
  return { ...lists, types: withRow(lists.types, type) }
}

export const withoutType = (lists: MoneyLists, { id }: Seen): MoneyLists => ({
  ...lists,
  types: without(lists.types, id),
})

/** The rows in their new order. One that has moved has another version, as the server stores it. */
const placed = <Row extends Seen>(before: readonly Row[], after: readonly Row[]): readonly Row[] =>
  after.map((row, place) =>
    before[place]?.id === row.id ? row : { ...row, version: row.version + 1 },
  )

export function inNewOrder(lists: MoneyLists, { list, ids }: ReorderInput): MoneyLists {
  const { accounts, types, categories } = lists
  if (list === "accounts") return { ...lists, accounts: placed(accounts, inOrder(accounts, ids)) }
  if (list === "types") return { ...lists, types: placed(types, inOrder(types, ids)) }
  const [main, others] = apart(categories, list)
  return { ...lists, categories: [...placed(main, inOrder(main, ids)), ...others] }
}

/** The main categories of a kind, which have an order of their own, and all the others. */
function apart(categories: readonly ListedCategory[], kind: ListedCategory["kind"]) {
  const isMain = (one: ListedCategory) => one.kind === kind && one.parentId === null
  return [categories.filter(isMain), categories.filter((one) => !isMain(one))] as const
}

/** A new one stands in front of "Other". */
export function withCategory(lists: MoneyLists, input: CategoryInput): MoneyLists {
  const { id, version, kind, name, icon, budget, smaller } = input
  const all = lists.categories
  const before = all.find((one) => one.id === id)
  const inside = smallerOf(all, id)
  const gone = inside.filter((one) => !smaller.some((kept) => kept.id === one.id))
  const main: ListedCategory = {
    ...(before ?? { parentId: null, hidden: false, starter: null, uses: 0 }),
    id,
    version: version + 1,
    kind,
    name,
    icon,
    budget,
    uses: gone.reduce((sum, { uses }) => sum + uses, before?.uses ?? 0),
  }
  const [mains, others] = apart(
    all.filter((one) => one.parentId !== id),
    kind,
  )
  const last = mains.findIndex(alwaysStays)
  // Its place gives it its first version, as it does to those that make room.
  const added = mains.toSpliced(last === -1 ? mains.length : last, 0, { ...main, version })
  return {
    ...lists,
    categories: [
      ...(before === undefined ? placed(mains, added) : withRow(mains, main)),
      ...others,
      ...smaller.map((one) => {
        const known = inside.find((other) => other.id === one.id)
        const fixed = { kind, parentId: id, icon: null, hidden: false, starter: null, budget: null }
        return { uses: 0, ...known, ...fixed, ...one, version: (known?.version ?? 0) + 1 }
      }),
    ],
  }
}

export const withBudgets = (lists: MoneyLists, { month, categories }: BudgetInput): MoneyLists => ({
  ...lists,
  monthlyBudget: month === null ? lists.monthlyBudget : month.now,
  categories: lists.categories.map((one) => {
    const change = categories.find(({ id }) => id === one.id)
    return change === undefined || change.now === one.budget
      ? one
      : { ...one, version: one.version + 1, budget: change.now }
  }),
})

export function withoutCategory(lists: MoneyLists, { id }: Seen): MoneyLists {
  const { categories } = lists
  return {
    ...lists,
    categories: isUsedCategory(categories, id)
      ? withHidden(categories, id, true)
      : categories.filter((one) => one.id !== id && one.parentId !== id),
  }
}

export const withCategoryAgain = (lists: MoneyLists, { id }: Seen): MoneyLists => ({
  ...lists,
  categories: withHidden(lists.categories, id, false),
})

const withHidden = (categories: readonly ListedCategory[], id: string, hidden: boolean) =>
  categories.map((one) => (one.id === id ? { ...one, version: one.version + 1, hidden } : one))
