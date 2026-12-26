import type { Behaviour } from "./behaviour"

/** Money I can spend: banks, cash, wallets. */
export const spend: Behaviour = {
  id: "spend",
  title: "Money I can spend",
  result: "Counts in safe to spend",
  example: "Joint account",
  owes: false,
  addsInterest: false,
  mayCount: true,
  fields: ["counts"],
  canBecome: (next) => next === "spend" || next === "aside",
  opening: "have",
  paymentName: null,
  whenReached: () => "Not spending.",
  namedAsSource: false,
  shortcut: null,
  monthFlow: null,
}
