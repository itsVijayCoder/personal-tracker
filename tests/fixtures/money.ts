import type { Account, BalanceCheck, CardAccount, Entry, OwnAccount } from "@/modules/money/domain"

const own = (id: string, name: string, change: Partial<OwnAccount> = {}): OwnAccount => ({
  id,
  name,
  holder: "me",
  behaviour: "spend",
  cash: false,
  counts: true,
  card: null,
  loan: null,
  ...change,
})

export const bank = own("bank", "Main bank")
export const secondBank = own("second", "Second bank")
export const cash = own("cash", "Cash", { cash: true })
export const savings = own("savings", "Savings", { behaviour: "aside" })
export const deposit = own("deposit", "Deposit", { behaviour: "aside" })
/** Its bill of the 20th is due on the 8th of the next month. */
export const card: CardAccount = {
  ...own("card", "Everyday card", { behaviour: "card" }),
  card: { statementDay: 20, dueDay: 8, paidFromId: "bank" },
}
/** Its bill of the 5th is due on the 25th of the same month. */
export const secondCard: CardAccount = {
  ...own("second-card", "Online card", { behaviour: "card" }),
  card: { statementDay: 5, dueDay: 25, paidFromId: "bank" },
}
/** At 12% a year, which is 1% a month, paid on the 5th. */
export const loan = own("loan", "Personal loan", {
  behaviour: "loan",
  loan: { rateBps: 1200, paymentDay: 5, since: null, earlier: [] },
})
export const secondLoan = own("second-loan", "Old card balance", {
  behaviour: "loan",
  loan: { rateBps: 2400, paymentDay: 5, since: null, earlier: [] },
})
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
  notForBill: false,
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
