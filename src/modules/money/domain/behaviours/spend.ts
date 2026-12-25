import type { Behaviour } from "./behaviour"

/** Money I can spend: banks, cash, wallets. */
export const spend: Behaviour = {
  id: "spend",
  owes: false,
  mayCount: true,
  fields: ["counts"],
  canBecome: (next) => next === "spend" || next === "aside",
  opening: "have",
  paymentName: null,
  namedAsSource: false,
  monthFlow: null,
}
