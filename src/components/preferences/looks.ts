/** What can be chosen about the look. Each is an attribute on <html> that tokens.css answers to. */
export const looks = {
  theme: ["auto", "day", "night"],
  sky: ["blue", "sea", "dawn", "slate"],
  buttons: ["ink", "blue", "green", "violet"],
  motion: ["full", "calm"],
} as const

/** The one place on the device where the preferences are kept. */
export const storedAs = "preferences"
