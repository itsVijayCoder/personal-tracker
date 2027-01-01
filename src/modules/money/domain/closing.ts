import type { Paise } from "@/shared/money"
import type { Account } from "./account"
import { behaviourOf } from "./behaviours"

/** Something that has to be done before an account can be closed. */
export type Obstacle =
  | { kind: "not-zero"; amount: Paise; owes: boolean }
  | { kind: "usual-account" }
  | { kind: "income-account" }
  | { kind: "last-spendable" }
  | { kind: "pays"; accountId: string; accountName: string }
  | { kind: "open-item"; name: string }

/** What rests on an account. */
export interface AccountUses {
  /** Signed: what is owed is below zero. */
  balance: Paise
  /** Something beyond what it was made with, so its past matters. */
  used: boolean
  isUsual: boolean
  isForIncome: boolean
  /** Whether another open one can be spent from. */
  anotherToSpend: boolean
  /** The open cards and loans that it pays. */
  pays: readonly { id: string; name: string }[]
  /** The names of what is still to come in or out of it. */
  openItems: readonly string[]
}

/** Whether money can be spent from it that you have. */
export const isToSpend = (account: Account): boolean =>
  account.holder === "me" && behaviourOf(account.behaviour).mayCount

/** Everything that is in the way, in the order in which a person would settle it. */
export function whatStopsClosing(account: Account, uses: AccountUses): readonly Obstacle[] {
  const { balance, used, isUsual, isForIncome, anotherToSpend, pays, openItems } = uses
  const obstacles: Obstacle[] = []
  // One that was never used is deleted, and its first figure with it.
  if (used && balance !== 0) {
    const owes = account.holder === "person" || behaviourOf(account.behaviour).owes
    obstacles.push({ kind: "not-zero", amount: balance, owes })
  }
  for (const { id, name } of pays) {
    obstacles.push({ kind: "pays", accountId: id, accountName: name })
  }
  for (const name of openItems) obstacles.push({ kind: "open-item", name })
  if (isToSpend(account) && !anotherToSpend) return [...obstacles, { kind: "last-spendable" }]
  if (isUsual) obstacles.push({ kind: "usual-account" })
  if (isForIncome) obstacles.push({ kind: "income-account" })
  return obstacles
}

/** Whether choosing another account for it is all that it takes. */
export const isAboutChoice = ({ kind }: Obstacle): boolean =>
  kind === "usual-account" || kind === "income-account"

export const lastSpendable = "It is the only account you can spend from. Add another one first."

/**
 * Why nothing planned can rest on an account that is closed: that one has to be there first, or stays
 * open when it is this change that would close it.
 */
export const onClosedText = (
  name: string,
  { account, goesTo, closes }: { account: string; goesTo: boolean; closes: boolean },
): string => {
  if (closes) return `${account} is still used by ${name}. Change or end that first.`
  return goesTo
    ? `${name} goes to ${account}, which is closed. Show that one first.`
    : `${account} pays ${name} and is closed. Show that one first.`
}

/** The sentence for the person. `write` says how an amount is shown, as amounts can be hidden. */
export function obstacleText(obstacle: Obstacle, write: (amount: Paise) => string): string {
  switch (obstacle.kind) {
    case "not-zero": {
      const { amount, owes } = obstacle
      const shown = owes && amount < 0 ? `${write(-amount)} owed` : write(amount)
      return `It still shows ${shown}. Move that first, or check the amount to set it to zero.`
    }
    case "pays":
      return `It pays ${obstacle.accountName}. Let another account pay that first.`
    case "open-item":
      return `${obstacle.name} still uses it. Change or end that first.`
    case "last-spendable":
      return lastSpendable
    case "usual-account":
      return "You usually pay with it. Choose another one for that."
    case "income-account":
      return "Your income arrives in it. Choose another one for that."
  }
}
