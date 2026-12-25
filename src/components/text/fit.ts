const sizes = {
  figure: "var(--text-4xl)",
  title: "var(--text-3xl)",
  row: "var(--text-base)",
  note: "var(--text-xs)",
}

/** How wide a text of digits is at most, in em. */
const widthOf = (text: string) => text.length * 0.45 + text.replaceAll(/[^\d•]/g, "").length * 0.15

/** The size of a text that must stay on one line: smaller if there is no room for it. */
export const fit = (size: keyof typeof sizes, text: string, room: string): string =>
  `min(${sizes[size]}, (${room}) / ${widthOf(text)})`
