"use client"

import { type RefObject, useLayoutEffect, useState } from "react"
import type { Room } from "./chart-scale"

/** How large a drawing is. Nothing is drawn before that is known. */
export function useRoom(place: RefObject<HTMLElement | null>): Room | null {
  const [room, setRoom] = useState<Room | null>(null)
  useLayoutEffect(() => {
    const element = place.current
    if (element === null) return
    const measure = () => {
      setRoom({ width: element.clientWidth, height: element.clientHeight })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [place])
  return room
}
