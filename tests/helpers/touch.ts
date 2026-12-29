import { cdp } from "vitest/browser"

type Point = readonly [x: number, y: number]

/** Moves a finger over the page, with real touch events. Takes 16 ms for each step, as a phone does. */
export async function drag(from: Point, to: Point, steps = 10): Promise<void> {
  // The test runs in a frame, the finger is on the page around it.
  const frame = window.frameElement?.getBoundingClientRect() ?? { x: 0, y: 0 }
  const at = (part: number) => [
    {
      x: frame.x + from[0] + (to[0] - from[0]) * part,
      y: frame.y + from[1] + (to[1] - from[1]) * part,
    },
  ]
  const send = (
    type: "touchStart" | "touchMove" | "touchEnd",
    touchPoints: { x: number; y: number }[],
  ) => cdp().send("Input.dispatchTouchEvent", { type, touchPoints })

  await send("touchStart", at(0))
  for (let step = 1; step <= steps; step++) {
    await send("touchMove", at(step / steps))
    await new Promise((resolve) => setTimeout(resolve, 16))
  }
  await send("touchEnd", [])
}

/** Touches the middle of something with a finger, and lets it go. */
export async function tap(element: Element): Promise<void> {
  const { left, right, top, bottom } = element.getBoundingClientRect()
  // A row that scrolls sideways may show only a part of it.
  const x = (Math.max(left, 0) + Math.min(right, innerWidth)) / 2
  const y = (top + bottom) / 2
  if (!element.contains(document.elementFromPoint(x, y))) {
    throw new Error(`something lies over ${element.textContent}`)
  }
  await drag([x, y], [x, y], 0)
}
