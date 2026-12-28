import { behaviourOf, isToSpend, type ListedAccount, type MoneyLists } from "@/modules/money/domain"
import type { MoneySnapshot } from "@/modules/timeline/domain"
import { billsToPay } from "./bills-to-pay"

/** A transfer that is made often, one tap to fill in. */
export interface Shortcut {
  id: string
  kind: "pay" | "cash" | "save" | "lend"
  label: string
  /** Null when there is no account that it could come from. */
  fromId: string | null
  /** Null where somebody has to choose. */
  toId: string | null
}

/** Each card with a balance, cash, savings and lending, for what is there. */
export function shortcutsIn(lists: MoneyLists, snapshot: MoneySnapshot): readonly Shortcut[] {
  const bills = billsToPay(snapshot)
  const open = lists.accounts.filter(({ closed }) => !closed)
  const sourceOf = ({ id, card }: Pick<ListedAccount, "id" | "card">): string | null => {
    const others = open.filter((one) => one.id !== id)
    // A bill that is out leaves the account that it was made for.
    const bill = bills.find(({ cardId }) => cardId === id)
    const usual = [bill?.paidFromId, card?.paidFromId, lists.incomeAccountId].flatMap((wanted) =>
      others.filter((one) => one.id === wanted),
    )
    return (usual[0] ?? others.find(isToSpend))?.id ?? null
  }
  const goingTo = (account: ListedAccount) => ({
    id: account.id,
    fromId: sourceOf(account),
    toId: account.id,
  })
  const shortcutOf = ({ behaviour }: ListedAccount) => behaviourOf(behaviour).shortcut

  const cards = open.filter((one) => shortcutOf(one) === "pay" && one.balance < 0)
  const cash = open.find((account) => account.cash)
  const savings = open.find((one) => shortcutOf(one) === "save")
  return [
    ...cards.map((one): Shortcut => ({ ...goingTo(one), kind: "pay", label: `Pay ${one.name}` })),
    ...(cash ? [{ ...goingTo(cash), kind: "cash", label: "Take out cash" } as const] : []),
    ...(savings ? [{ ...goingTo(savings), kind: "save", label: "Save" } as const] : []),
    { id: "lend", kind: "lend", label: "Lend", fromId: null, toId: null },
  ]
}
