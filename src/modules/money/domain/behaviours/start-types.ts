import type { ListIcon } from "../icons"
import type { BehaviourId } from "./behaviour"

interface StartType {
  name: string
  icon: ListIcon
  behaviour: BehaviourId
  cash: boolean
}

/** The types of account that the app starts with. After that they are the owner's own. */
export const startTypes: readonly StartType[] = [
  { name: "Bank account", icon: "bank", behaviour: "spend", cash: false },
  { name: "Credit card", icon: "card", behaviour: "card", cash: false },
  { name: "Cash", icon: "cash", behaviour: "spend", cash: true },
  { name: "Wallet", icon: "wallet", behaviour: "spend", cash: false },
  { name: "Savings", icon: "savings", behaviour: "aside", cash: false },
  { name: "Investment", icon: "chart", behaviour: "aside", cash: false },
  { name: "Loan", icon: "percent", behaviour: "loan", cash: false },
]
