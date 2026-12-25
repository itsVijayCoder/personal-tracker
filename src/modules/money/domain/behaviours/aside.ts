import type { Behaviour } from "./behaviour"

/** Money set aside: savings, deposits, investments. */
export const aside: Behaviour = {
  id: "aside",
  owes: false,
  mayCount: false,
  fields: [],
  canBecome: (next) => next === "aside" || next === "spend",
  opening: "have",
  paymentName: null,
  namedAsSource: true,
  monthFlow: "saved",
}
