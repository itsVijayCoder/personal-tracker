import type { Behaviour } from "./behaviour"

/** Owed and paid over time: loans, an old card balance. */
export const loan: Behaviour = {
  id: "loan",
  title: "Owed, paid over time",
  result: "Only the monthly payment counts",
  owes: true,
  mayCount: false,
  fields: ["rateBps", "payment", "paymentDay", "paidFromId"],
  canBecome: (next) => next === "loan",
  opening: "owe",
  paymentName: (account) => `${account} payment`,
  namedAsSource: true,
  monthFlow: "toLoans",
}
