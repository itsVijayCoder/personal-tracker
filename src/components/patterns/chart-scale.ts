/* Where things stand in every chart, in px of its drawing. */

export interface Room {
  width: number
  height: number
}

/** What is left free at both sides of a chart that reaches the edges. */
export const side = 22

/** How high values stand. Zero is always in it, so that a step looks as large as it is. */
export function heightsBetween(
  values: readonly number[],
  { foot, top }: { foot: number; top: number },
): (value: number) => number {
  const low = Math.min(0, ...values)
  const high = Math.max(0, ...values, low + 1)
  return (value) => foot - ((value - low) / (high - low)) * (foot - top)
}

/** The width in equal parts, one for each day or month. */
export function slotsOf(count: number, { width }: Pick<Room, "width">, free = side) {
  const slot = (width - 2 * free) / count
  return {
    slot,
    middle: (at: number) => free + (at + 0.5) * slot,
    under: (x: number) => Math.min(count - 1, Math.max(0, Math.floor((x - free) / slot))),
  }
}

const corner = 4

interface Bar {
  middle: number
  width: number
  foot: number
  height: number
}

/** A bar with round corners at its top. */
export function barPath({ middle, width, foot, height }: Bar): string {
  const bend = Math.min(corner, width / 2, height)
  return [
    `M${middle - width / 2} ${foot}V${foot - height + bend}`,
    `q0-${bend} ${bend}-${bend}h${width - 2 * bend}`,
    `q${bend} 0 ${bend} ${bend}V${foot}z`,
  ].join("")
}
