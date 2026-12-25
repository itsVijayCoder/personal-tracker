import type { Account } from "./account"
import { behaviourOf } from "./behaviours"

/** What a transfer is called. Worked out each time, so a renamed account renames it everywhere. */
export function transferName(from: Account, to: Account): string {
  if (to.holder === "person") return `Lent to ${to.name}`
  if (from.holder === "person") return `From ${from.name}`
  const payment = behaviourOf(to.behaviour).paymentName
  if (payment !== null) return payment(to.name)
  if (behaviourOf(from.behaviour).namedAsSource) return `From ${from.name}`
  return to.cash ? "Cash withdrawn" : `To ${to.name}`
}
