/** The display font comes with the app. The other one is the device's, and some are much wider. */
const display = { digit: 0.6, other: 0.45 }
const device = { digit: 0.7, other: 0.5 }

const sizes = {
  figure: { size: "var(--text-4xl)", font: display },
  wallet: { size: "2.375rem", font: display },
  title: { size: "var(--text-3xl)", font: display },
  sum: { size: "1.625rem", font: display },
  tile: { size: "1.4375rem", font: display },
  row: { size: "var(--text-base)", font: device },
  small: { size: "var(--text-sm)", font: device },
  note: { size: "var(--text-xs)", font: device },
}

/** The size of a text that must stay on one line: smaller if there is no room for it. */
export function fit(name: keyof typeof sizes, text: string, room: string): string {
  const { size, font } = sizes[name]
  const digits = text.replaceAll(/[^\d•]/g, "").length
  // At most, in em.
  const width = digits * font.digit + (text.length - digits) * font.other
  return `min(${size}, (${room}) / ${width})`
}
