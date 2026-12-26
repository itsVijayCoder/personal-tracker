import type { Behaviour } from "./behaviour"

/** Owed and paid over time: loans, an old card balance. */
export const loan: Behaviour = {
  id: "loan",
  title: "Owed, paid over time",
  result: "Only the monthly payment counts",
  example: "Bike loan",
  owes: true,
  addsInterest: true,
  mayCount: false,
  fields: ["payment", "rateBps", "paymentDay", "paidFromId"],
  canBecome: (next) => next === "loan",
  opening: "owe",
  paymentName: (account) => `${account} payment`,
  whenReached: (left) => `${left} left to pay.`,
  namedAsSource: true,
  shortcut: null,
  monthFlow: "toLoans",
}
