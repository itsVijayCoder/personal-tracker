/** Red, green, blue from 0 to 255, and how much covers what is below, from 0 to 1. */
export type Colour = readonly [number, number, number, number]

export function parseColour(text: string): Colour {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(text)
  const parts = hex
    ? hex.slice(1).map((part) => parseInt(part, 16))
    : /^rgba\(([^)]+)\)$/.exec(text)?.[1]?.split(",").map(Number)
  const [red, green, blue, alpha = 1] = parts ?? []
  if (red === undefined || green === undefined || blue === undefined || Number.isNaN(alpha)) {
    throw new Error(`${text} is not a colour that the test can read.`)
  }
  return [red, green, blue, alpha]
}

export function over(above: Colour, below: Colour): Colour {
  const mix = (index: 0 | 1 | 2) => above[index] * above[3] + below[index] * (1 - above[3])
  return [mix(0), mix(1), mix(2), 1]
}

function luminance([red, green, blue]: Colour): number {
  const linear = (value: number) => {
    const part = value / 255
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
}

/** As in WCAG 2.2, from 1 to 21. */
export function contrast(one: Colour, other: Colour): number {
  const [light, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a) as [number, number]
  return (light + 0.05) / (dark + 0.05)
}
