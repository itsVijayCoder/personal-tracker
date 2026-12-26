import { behaviourOf, isToSpend, type ListedAccount, type MoneyLists } from "@/modules/money/domain"
import type { Paise } from "@/shared/money"

/** A transfer that is made often, one tap to fill in. */
export interface Shortcut {
  id: string
  kind: "pay" | "cash" | "save" | "lend"
  label: string
  /** Null when there is no account that it could come from. */
  fromId: string | null
  /** Null where somebody has to choose. */
  toId: string | null
  /** What is owed. Null when nobody can know how much. */
  amount: Paise | null
}

/**
 * Each card with a balance, cash, savings and lending, for what is there. When the balances are old,
 * a shortcut fills in no amount.
 */
export function shortcutsIn(lists: MoneyLists, { isOld }: { isOld: boolean }): readonly Shortcut[] {
  const open = lists.accounts.filter(({ closed }) => !closed)
  const sourceOf = ({ id, card }: Pick<ListedAccount, "id" | "card">): string | null => {
    const others = open.filter((one) => one.id !== id)
    const usual = [card?.paidFromId, lists.incomeAccountId].flatMap((wanted) =>
      others.filter((one) => one.id === wanted),
    )
    return (usual[0] ?? others.find(isToSpend))?.id ?? null
  }
  const goingTo = (account: ListedAccount) => ({
    id: account.id,
    fromId: sourceOf(account),
    toId: account.id,
    amount: null,
  })
  const shortcutOf = ({ behaviour }: ListedAccount) => behaviourOf(behaviour).shortcut

  const cards = open.filter((one) => shortcutOf(one) === "pay" && one.balance < 0)
  const cash = open.find((account) => account.cash)
  const savings = open.find((one) => shortcutOf(one) === "save")
  return [
    ...cards.map((one): Shortcut => ({
      ...goingTo(one),
      kind: "pay",
      label: `Pay ${one.name}`,
      amount: isOld ? null : -one.balance,
    })),
    ...(cash ? [{ ...goingTo(cash), kind: "cash", label: "Take out cash" } as const] : []),
    ...(savings ? [{ ...goingTo(savings), kind: "save", label: "Save" } as const] : []),
    { id: "lend", kind: "lend", label: "Lend", fromId: null, toId: null, amount: null },
  ]
}
