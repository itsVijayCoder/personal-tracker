import type { Account, BalanceCheck, BehaviourId, Entry } from "@/modules/money/domain"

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

/** An expense of ₹200 from the main bank on 21 December, typed at 9:00 that day, unless told otherwise. */
export const entry = (change: Partial<Entry> = {}): Entry => ({
  id: "entry",
  kind: "out",
  accountId: "bank",
  toAccountId: null,
  amount: 200_00,
  date: "2026-12-21",
  enteredAt: at(21, 9),
  note: "",
  categoryId: null,
  goalId: null,
  itemId: null,
  assumed: false,
  beforeCheck: false,
  toBeforeCheck: false,
  nextBill: false,
  ...change,
})

/** A moment in India in December 2026. */
export const at = (day: number, hour: number, minute = 0): number =>
  Date.UTC(2026, 11, day, hour - 5, minute - 30)

/** The main bank showed ₹5,000 on 20 December at 10:00, unless told otherwise. */
export const check = (change: Partial<BalanceCheck> = {}): BalanceCheck => ({
  accountId: "bank",
  amount: 5_000_00,
  date: "2026-12-20",
  checkedAt: at(20, 10),
  ofStatement: false,
  ...change,
})
