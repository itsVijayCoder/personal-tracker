import type { Behaviour } from "./behaviour"

/** Owed and cleared every month: credit cards. */
export const card: Behaviour = {
  id: "card",
  title: "Owed, cleared every month",
  result: "Comes off safe to spend straight away",
  example: "Shopping card",
  owes: true,
  addsInterest: false,
  mayCount: false,
  fields: ["statementDay", "dueDay", "paidFromId", "billed", "limit"],
  canBecome: (next) => next === "card",
  opening: "owe",
  paymentName: (account) => `${account} bill paid`,
  whenReached: () => "Not new spending.",
  namedAsSource: true,
  shortcut: "pay",
  monthFlow: null,
}
