import type { Behaviour } from "./behaviour"

/** Money set aside: savings, deposits, investments. */
export const aside: Behaviour = {
  id: "aside",
  title: "Money set aside",
  result: "Yours, but never counted as safe to spend",
  example: "Fixed deposit",
  owes: false,
  addsInterest: false,
  mayCount: false,
  fields: [],
  canBecome: (next) => next === "aside" || next === "spend",
  opening: "have",
  paymentName: null,
  whenReached: () => "Still yours, not spent.",
  namedAsSource: true,
  shortcut: "save",
  monthFlow: "saved",
}
