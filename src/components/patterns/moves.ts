import { spring } from "motion"

/** The spring of everything that is dragged: how long it swings in seconds, and how soon it rests. */
const swing = 0.42
const rest = 0.92

const isCalm = (element: Element) =>
  getComputedStyle(element).getPropertyValue("--move").trim() === "0"

/** Draws once for each frame until `draw` says that it is done. Gives back what stops it. */
function eachFrame(draw: (elapsed: number) => boolean): () => void {
  let began: number | undefined
  let frame = requestAnimationFrame(function step(now) {
    began ??= now
    if (!draw(now - began)) frame = requestAnimationFrame(step)
  })
  return () => {
    cancelAnimationFrame(frame)
  }
}

/** Goes from 0 to 1 in some milliseconds, fast at first. */
export const glide = (length: number, draw: (way: number) => void): (() => void) =>
  eachFrame((elapsed) => {
    const part = length === 0 ? 1 : Math.min(elapsed / length, 1)
    draw(part === 1 ? 1 : 1 - (1 - part) ** 4)
    return part === 1
  })

interface Throw {
  from: number
  to: number
  /** In the same unit, for each second: what the finger had when it let go. */
  velocity: number
  /** Close enough to the end to stand still. */
  near: number
}

/** Swings to a value and rests there. In calm movement it is there at once. */
export function springTo(
  element: Element,
  { from, to, velocity, near }: Throw,
  draw: (value: number) => void,
): () => void {
  if (isCalm(element) || (from === to && velocity === 0)) {
    draw(to)
    return () => undefined
  }
  const pull = (2 * Math.PI) / swing
  const path = spring({
    keyframes: [from, to],
    velocity,
    stiffness: pull ** 2,
    damping: 2 * rest * pull,
    mass: 1,
    restDelta: near,
    restSpeed: near * 5,
  })
  return eachFrame((elapsed) => {
    const { value, done } = path.next(elapsed)
    draw(done ? to : value)
    return done
  })
}

/** The milliseconds of something that only a script can draw. None in calm movement. */
export const timeFor = (element: Element, length: number): number => (isCalm(element) ? 0 : length)
