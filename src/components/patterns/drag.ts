import type { PointerEvent as Pressed } from "react"

/** A finger that moves less than this stays a tap. */
const slack = 7
/** Speed is what the last few moves say, and none after the finger has rested for so long. */
const lastMoves = 5
const rested = 70
/** A click that belongs to a drag comes right behind it. */
const clickAfter = 60

interface Drag {
  /** The first move that is more than a tap. */
  start?: () => void
  move: (at: { x: number; dx: number }) => void
  /** Let go after a drag, with its speed in px for each second. */
  drop: (at: { dx: number; speed: number }) => void
  /** Another gesture took over, such as the page that scrolls. */
  cancel: () => void
  /** Pressed and let go in one place. */
  tap?: (x: number) => void
}

/**
 * Follows one finger sideways from its press on. The element needs `touch-action: pan-y`, so that
 * the page can still be scrolled there: the browser then ends the drag itself.
 */
export function followFinger(pressed: Pressed<HTMLElement>, drag: Drag): void {
  const element = pressed.currentTarget
  const { pointerId, clientX: left, clientY: top, isPrimary, button } = pressed
  if (!isPrimary || button !== 0) return
  const until = new AbortController()
  const { signal } = until
  const moves = [{ at: pressed.timeStamp, x: left }]
  let isDragged = false

  const speedAt = (now: number): number => {
    const [first, last] = [moves[0], moves.at(-1)]
    if (first === undefined || last === undefined || now - last.at > rested) return 0
    return ((last.x - first.x) / Math.max(1, last.at - first.at)) * 1000
  }
  const isOther = (event: PointerEvent) => event.pointerId !== pointerId

  const move = (event: PointerEvent) => {
    if (isOther(event)) return
    const { clientX: x, clientY: y } = event
    const dx = x - left
    if (!isDragged) {
      const dy = y - top
      if (Math.hypot(dx, dy) < slack) return
      // Up or down is about the page, also in the moment before the browser says so.
      if (Math.abs(dy) > Math.abs(dx)) {
        until.abort()
        return
      }
      isDragged = true
      element.setPointerCapture(pointerId)
      drag.start?.()
    }
    moves.push({ at: event.timeStamp, x })
    if (moves.length > lastMoves) moves.shift()
    drag.move({ x, dx })
  }
  const up = (event: PointerEvent) => {
    if (isOther(event)) return
    until.abort()
    if (!isDragged) {
      drag.tap?.(event.clientX)
      return
    }
    // The click that follows is part of the drag, and must press no button under the finger.
    const swallow = (click: Event) => {
      click.stopPropagation()
      click.preventDefault()
    }
    // Only here, as a click anywhere else is somebody's next one.
    element.addEventListener("click", swallow, { capture: true, once: true })
    setTimeout(() => {
      element.removeEventListener("click", swallow, { capture: true })
    }, clickAfter)
    drag.drop({ dx: event.clientX - left, speed: speedAt(event.timeStamp) })
  }
  const cancel = (event: PointerEvent) => {
    if (isOther(event)) return
    until.abort()
    if (isDragged) drag.cancel()
  }
  window.addEventListener("pointermove", move, { signal })
  window.addEventListener("pointerup", up, { signal })
  window.addEventListener("pointercancel", cancel, { signal })
}
