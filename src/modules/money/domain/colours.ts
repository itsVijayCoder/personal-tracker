/** The colours of accounts. Each was measured by day and by night, so there is no free choice. */
export const accountColours = [
  "ink",
  "blue",
  "steel",
  "indigo",
  "teal",
  "violet",
  "plum",
  "clay",
] as const
export type AccountColour = (typeof accountColours)[number]
