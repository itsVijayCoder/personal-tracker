/** The eight colours an account can have, in the order of the design, each as its ground. */
export const colours = {
  ink: "bg-account-ink",
  blue: "bg-account-blue",
  steel: "bg-account-steel",
  indigo: "bg-account-indigo",
  teal: "bg-account-teal",
  violet: "bg-account-violet",
  plum: "bg-account-plum",
  clay: "bg-account-clay",
} as const

export type Colour = keyof typeof colours
