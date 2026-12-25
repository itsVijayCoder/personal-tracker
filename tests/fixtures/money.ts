import type { Account, BehaviourId } from "@/modules/money/domain"

const own = (id: string, name: string, behaviour: BehaviourId, cash = false): Account => ({
  id,
  name,
  holder: "me",
  behaviour,
  cash,
})

export const bank = own("bank", "Main bank", "spend")
export const secondBank = own("second", "Second bank", "spend")
export const cash = own("cash", "Cash", "spend", true)
export const savings = own("savings", "Savings", "aside")
export const deposit = own("deposit", "Deposit", "aside")
export const card = own("card", "Everyday card", "card")
export const secondCard = own("second-card", "Online card", "card")
export const loan = own("loan", "Personal loan", "loan")
export const secondLoan = own("second-loan", "Old card balance", "loan")
export const ravi: Account = { id: "ravi", name: "Ravi", holder: "person" }
export const meena: Account = { id: "meena", name: "Meena", holder: "person" }
