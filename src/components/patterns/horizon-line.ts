import { heightsBetween, type Room, side } from "./chart-scale"

/* Where the line of the horizon runs, in px of its drawing. */

/** What is left free above the highest value and below the lowest. */
const above = 40
const below = 62
const corner = 7

/** How far to the right a day stands. It can be between two days. */
export const xOf = (day: number, { width }: Room, last: number): number =>
  side + (day * (width - 2 * side)) / last

/** Which day a finger is on, between the first and the last. */
export const dayAt = (x: number, { width }: Room, last: number): number =>
  Math.min(last, Math.max(0, ((x - side) / (width - 2 * side)) * last))

/** How high values stand on it. */
export const heights = (values: readonly number[], { height }: Room): ((value: number) => number) =>
  heightsBetween(values, { foot: height - below, top: above })

const round = (length: number) => Math.round(length * 100) / 100

/** A line that keeps its height until the next day, with rounded corners. From edge to edge. */
export function steppedLine(tops: readonly number[], room: Room): string {
  const last = tops.length - 1
  const widest = (xOf(1, room, last) - xOf(0, room, last)) / 2
  let path = `M0 ${round(tops[0] ?? 0)}`
  tops.forEach((to, day) => {
    const from = tops[day - 1] ?? to
    const rise = Math.abs(to - from)
    // Too little to see, and too little for a corner.
    if (rise < 0.4) return
    const bend = Math.min(corner, rise / 2, widest)
    const down = to > from ? bend : -bend
    const x = xOf(day, room, last)
    const points = [
      `H${round(x - bend)}`,
      `Q${round(x)} ${round(from)} ${round(x)} ${round(from + down)}`,
      `V${round(to - down)}`,
      `Q${round(x)} ${round(to)} ${round(x + bend)} ${round(to)}`,
    ]
    path += points.join("")
  })
  return `${path}H${round(room.width)}`
}
